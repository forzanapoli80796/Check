import { getStorage } from './storage';
import { MANAGEMENT_CATEGORY_NAME, MANAGEMENT_MISSING_SETTING_KEY } from '@shared/management';

export async function missingReport(date: unknown, storeFilter?: string) {
  const storage = await getStorage();


  // Determine target date (default: yesterday)
  let targetDate: Date;
  if (date && typeof date === 'string') {
    targetDate = new Date(date);
  } else {
    targetDate = new Date();
    targetDate.setDate(targetDate.getDate() - 1);
  }

  const dayStart = new Date(targetDate);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(targetDate);
  dayEnd.setHours(23, 59, 59, 999);

  // Load data
  const allCategories = await storage.getCategories();
  const allTasks = await storage.getTasks();
  const allChecklists = await storage.getChecklists();

  // Filter checklists submitted on the target day
  const dayChecklists = allChecklists.filter(c => {
    if (!c.submittedAt) return false;
    const d = new Date(c.submittedAt);
    return d >= dayStart && d <= dayEnd;
  });

  // Only consider categories that are checklist-relevant (not whiteboard, not parent containers)
  // Admin can switch off reporting for the Betriebsleitung area (default: reported)
  const managementSetting = await storage.getSettingByKey(MANAGEMENT_MISSING_SETTING_KEY);
  const reportManagement = managementSetting ? managementSetting.value : true;
  const managementParentIds = new Set(
    allCategories.filter(c => c.name === MANAGEMENT_CATEGORY_NAME && !c.parentId).map(c => c.id)
  );
  const isManagementCategory = (cat: { id: string; parentId: string | null }) =>
    managementParentIds.has(cat.id) || (cat.parentId !== null && managementParentIds.has(cat.parentId));

  const relevantCategories = allCategories.filter(cat =>
    cat.categoryType !== 'whiteboard' &&
    !cat.isSubcategoryParent &&
    (reportManagement || !isManagementCategory(cat))
  );

  const STORES = ['JP23', 'KP5', 'TS17'];
  const SHIFT_COMBOS = [
    'frühschicht_schichtanfang',
    'frühschicht_schichtende',
    'spätschicht_schichtanfang',
    'spätschicht_schichtende',
  ];

  const missing: Array<{
    categoryId: string;
    categoryName: string;
    store: string;
    shiftType: string;
  }> = [];

  for (const cat of relevantCategories) {
    const catTasks = allTasks.filter(t => t.categoryId === cat.id);

    for (const store of STORES) {
      const storeTasks = catTasks.filter(t =>
        !t.stores || t.stores.length === 0 || t.stores.includes(store)
      );

      if (storeTasks.length === 0) continue; // No tasks for this store → skip

      if (cat.useShifts) {
        // Determine which shift combos are expected based on tasks
        const excluded = cat.excludedShiftCombos ?? [];
        // TS17 only ever asks START/ENDE (no separate Frühschicht/Spätschicht selection):
        // START submits as frühschicht_schichtanfang, ENDE submits as spätschicht_schichtende.
        // The other two combos can never be submitted for TS17, so they must never be reported as missing.
        const ts17Excluded = ['frühschicht_schichtende', 'spätschicht_schichtanfang'];
        const expectedCombos = SHIFT_COMBOS.filter(combo => {
          if (excluded.includes(combo)) return false;
          if (store === 'TS17' && ts17Excluded.includes(combo)) return false;
          const [shift, phase] = combo.split('_') as [string, string];
          return storeTasks.some(t =>
            (t.shift === shift || t.shift === 'both') &&
            (t.shiftPhase === phase || t.shiftPhase === 'both')
          );
        });

        for (const shiftType of expectedCombos) {
          const submitted = dayChecklists.some(
            c => c.categoryId === cat.id && c.store === store && c.shiftType === shiftType
          );
          if (!submitted) {
            missing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType });
          }
        }
      } else {
        // Simple/inventory: expect one submission per store
        const submitted = dayChecklists.some(
          c => c.categoryId === cat.id && c.store === store
        );
        if (!submitted) {
          missing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType: 'keine_schicht' });
        }
      }
    }
  }

  // All day-restricted categories use "next-day" reporting:
  // They are excluded from the general missing pool and handled by dedicated daily handlers.
  // Each handler checks the PREVIOUS day's submissions when the admin views the NEXT day.
  // 0=Sun 1=Mon 2=Tue 3=Wed 4=Thu 5=Fri 6=Sat

  // Derive local day-of-week from the date query param (or targetDate) to avoid UTC shift
  const dateStr = typeof date === 'string' ? date : targetDate.toISOString().split('T')[0];
  const [yr, mo, dy] = dateStr.split('-').map(Number);
  const targetDayOfWeek = new Date(yr, mo - 1, dy).getDay();

  // Helper: filter already-loaded allChecklists by a local date (avoids broken getChecklistsByDateRange)
  const checklistsForLocalDate = (localDy: number) => {
    const d = new Date(yr, mo - 1, localDy);
    const start = new Date(d); start.setHours(0, 0, 0, 0);
    const end = new Date(d); end.setHours(23, 59, 59, 999);
    return allChecklists.filter(c => {
      if (!c.submittedAt) return false;
      const ts = new Date(c.submittedAt);
      return ts >= start && ts <= end;
    });
  };

  // Day-restricted category names — excluded from the general pool entirely
  const DAY_RESTRICTED_NAMES = new Set([
    'Montagsliste',
    'Mittwochsliste',
    'Sonder/Samstagsreinigung',
    'MHD-Check',
  ]);

  const filteredMissing = missing.filter(entry => {
    const nameLower = entry.categoryName.toLowerCase();
    // INVENTUR/NON-FOOD: never show as missing
    if (nameLower.includes('inventur') || nameLower.includes('non-food')) return false;
    // All day-restricted categories: handled by dedicated daily handlers below
    if (DAY_RESTRICTED_NAMES.has(entry.categoryName)) return false;
    return true;
  });

  // Rule: submitted on Day X → error appears ONLY on Day X+1 (Folgetag).
  // Admin defaults to yesterday, so selectedDate = Day X → targetDayOfWeek = X's DOW.
  // Each handler checks the selected day itself (dy), not dy-1.
  // 0=Sun 1=Mon 2=Tue 3=Wed 4=Thu 5=Fri 6=Sat

  // ── MONDAY selected (admin opened Tuesday): Montagsliste alle Stores ─────
  if (targetDayOfWeek === 1) {
    const dayChecklists = checklistsForLocalDate(dy);
    const cat = allCategories.find(c => c.name === 'Montagsliste');
    if (cat) {
      for (const store of ['JP23', 'KP5', 'TS17']) {
        const submitted = dayChecklists.some(c => c.categoryId === cat.id && c.store === store);
        if (!submitted) filteredMissing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType: 'keine_schicht' });
      }
    }
  }

  // ── WEDNESDAY selected (admin opened Thursday): Mittwochsliste ──────────
  // Alle Stores (JP23, KP5, TS17) – Frühschicht (TS17: START).
  if (targetDayOfWeek === 3) {
    const dayChecklists = checklistsForLocalDate(dy);
    const cat = allCategories.find(c => c.name === 'Mittwochsliste');
    if (cat) {
      for (const store of ['JP23', 'KP5', 'TS17']) {
        const submitted = dayChecklists.some(c => c.categoryId === cat.id && c.store === store);
        if (!submitted) filteredMissing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType: 'keine_schicht' });
      }
    }
  }

  // ── FRIDAY selected (admin opened Saturday): MHD-Check ──────────────────
  if (targetDayOfWeek === 5) {
    const dayChecklists = checklistsForLocalDate(dy);
    const cat = allCategories.find(c => c.name === 'MHD-Check');
    if (cat) {
      for (const store of STORES) {
        const submitted = dayChecklists.some(c => c.categoryId === cat.id && c.store === store);
        if (!submitted) filteredMissing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType: 'keine_schicht' });
      }
    }
  }

  // ── SATURDAY selected (admin opened Sunday): Sonder/Samstagsreinigung ───
  // Nur JP23 & KP5 – TS17 erhält diese Liste nicht
  if (targetDayOfWeek === 6) {
    const dayChecklists = checklistsForLocalDate(dy);
    const cat = allCategories.find(c => c.name === 'Sonder/Samstagsreinigung');
    if (cat) {
      for (const store of ['JP23', 'KP5']) {
        const submitted = dayChecklists.some(c => c.categoryId === cat.id && c.store === store);
        if (!submitted) filteredMissing.push({ categoryId: cat.id, categoryName: cat.name, store, shiftType: 'keine_schicht' });
      }
    }
  }

  const visible = filteredMissing.filter(e => !storeFilter || e.store === storeFilter);
  return {
    date: dateStr,
    totalMissing: visible.length,
    missing: visible,
    submittedCount: dayChecklists.filter(c => !storeFilter || c.store === storeFilter).length,
  };
}
