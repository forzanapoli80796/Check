import { useState, useEffect } from "react";
import { noAutofillProps } from "@/lib/no-autofill";
import { ArrowLeft, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { EmployeeWorkflowState } from "@/lib/types";
import { useLanguage } from "@/contexts/LanguageContext";

interface EmployeeDetailsProps {
  state: EmployeeWorkflowState;
  updateState: (updates: Partial<EmployeeWorkflowState>) => void;
  goBack: () => void;
}

export default function EmployeeDetails({ state, updateState, goBack }: EmployeeDetailsProps) {
  const { t } = useLanguage();
  const [name, setName] = useState(state.employeeName);
  const [selectedShift, setSelectedShift] = useState(state.selectedShift);
  // Skip shift selection for categories without shifts
  const useShifts = state.selectedAreaUseShifts !== false;
  // TS17 has no Frühschicht — shift is chosen via START/ENDE in next step
  const isTS17 = state.selectedStore === 'TS17';
  const isComplete = name.trim() && (!useShifts || selectedShift || isTS17);

  const selectShift = (shift: 'frühschicht' | 'spätschicht') => {
    setSelectedShift(shift);
  };

  const proceedToShiftPhase = () => {
    const employeeName = name.trim();
    const shift = !useShifts ? null : selectedShift;
    
    // Update state with employee details
    updateState({ 
      employeeName,
      selectedShift: shift,
      selectedShiftPhase: !useShifts ? null : null,
    });

    // Proceed to next step
    // For whiteboard categories, go directly to tasks (which will show the whiteboard)
    if (state.selectedAreaType === 'whiteboard') {
      updateState({ step: 'tasks' });
    } else {
      updateState({ 
        step: !useShifts ? 'tasks' : 'shift-phase'
      });
    }
  };

  useEffect(() => {
    updateState({ employeeName: name, selectedShift });
  }, [name, selectedShift]);

  return (
    <Card className="shadow-sm border border-gray-200">
      <CardContent className="pt-6">
        <div className="flex items-center mb-6">
          <div className="step-indicator mr-3">3</div>
          <h2 className="text-xl font-medium">
            {t.employee.detailsEntry.title}
          </h2>
        </div>
        <div className="space-y-4">
          <div>
            <Label htmlFor="forzacheck-mitarbeiter-details">
              {t.employee.detailsEntry.employeeName}
            </Label>
            <Input
              id="forzacheck-mitarbeiter-details"
              name="forzacheck-mitarbeiter-details"
              placeholder={t.employee.detailsEntry.enterName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-2"
              {...noAutofillProps}
            />
          </div>
          {/* Shift selection — not shown for TS17 (only START/ENDE in next step) */}
          {useShifts && !isTS17 && (
            <div>
              <Label className="block mb-3">{t.employee.detailsEntry.shift}</Label>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="outline"
                  onClick={() => selectShift('frühschicht')}
                  className={`p-3 ${selectedShift === 'frühschicht' ? 'selection-button selected' : 'selection-button'}`}
                >
                  <span className="text-green-600 mr-2">☀️</span>
                  {t.employee.detailsEntry.earlyShift}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => selectShift('spätschicht')}
                  className={`p-3 ${selectedShift === 'spätschicht' ? 'selection-button selected' : 'selection-button'}`}
                >
                  <span className="text-orange-600 mr-2">🌙</span>
                  {t.employee.detailsEntry.lateShift}
                </Button>
              </div>
            </div>
          )}

          {/* TS17: no Frühschicht/Spätschicht — will select START or ENDE in next step */}
          {useShifts && isTS17 && (
            <div className="bg-blue-50 p-3 rounded-lg">
              <p className="text-sm text-blue-800 font-medium">
                Im nächsten Schritt wählst du: <strong>START</strong> oder <strong>ENDE</strong> der Schicht.
              </p>
            </div>
          )}

          {/* Info message for categories without shifts */}
          {!useShifts && (
            <div className="bg-blue-50 p-3 rounded-lg">
              <p className="text-sm text-blue-800">
                {t.admin.areas.simpleChecklist}
              </p>
            </div>
          )}
        </div>
        <div className="flex space-x-3 mt-6">
          <Button 
            onClick={proceedToShiftPhase} 
            className="flex-1" 
            disabled={!isComplete}
          >
            {t.common.next}
          </Button>
          <Button variant="outline" onClick={goBack}>
            {t.common.back}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
