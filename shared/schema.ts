import { sql } from "drizzle-orm";
import { pgTable, primaryKey, text, varchar, timestamp, jsonb, boolean, integer, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const categories = pgTable("categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon").notNull(),
  iconColor: text("icon_color").default("#000000"), // Icon color in hex format
  useShifts: boolean("use_shifts").notNull().default(true), // true = mit Schichten, false = einfache Checkliste
  categoryType: text("category_type", { enum: ["shifts", "simple", "inventory", "whiteboard"] }).notNull().default("shifts"), // Option 1: Mit Schichten, Option 2: Einfache Checkliste, Option 3: Mit Mengenerfassung, Option 4: Digitales Whiteboard
  parentId: varchar("parent_id"), // Parent category ID for subcategories
  isSubcategoryParent: boolean("is_subcategory_parent").notNull().default(false), // true if this category has subcategories
  enforceReading: boolean("enforce_reading").notNull().default(false), // For whiteboard categories: true = employees must read and confirm once per shift
  excludedShiftCombos: text("excluded_shift_combos").array().default(sql`ARRAY[]::text[]`), // Shift combos to exclude, e.g. ['frühschicht_schichtende', 'spätschicht_schichtanfang']
  earlyShiftOnly: boolean("early_shift_only").notNull().default(false), // true = nur Frühschicht sieht diese Kategorie
  createdAt: timestamp("created_at").defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  categoryId: varchar("category_id").references(() => categories.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  icon: text("icon").notNull(),
  priority: text("priority", { enum: ["low", "medium", "high"] }).notNull().default("medium"),
  estimatedMinutes: text("estimated_minutes").default("5"),
  shift: text("shift", { enum: ["frühschicht", "spätschicht", "both"] }).notNull().default("both"),
  shiftPhase: text("shift_phase", { enum: ["schichtanfang", "schichtende", "both"] }).notNull().default("both"),
  stores: text("stores").array().default(sql`ARRAY['JP23', 'KP5', 'TS17']::text[]`), // Array of store codes this task applies to
  attachments: text("attachments").array(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const checklists = pgTable("checklists", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  categoryId: varchar("category_id").references(() => categories.id).notNull(),
  employeeName: text("employee_name").notNull(),
  store: text("store").notNull(),
  shiftType: text("shift_type").notNull(),
  completedTasks: jsonb("completed_tasks").notNull().default('[]'), // array of task IDs
  images: jsonb("images").default('[]'), // array of image URLs/base64 data for Betriebsleiter
  taskImages: jsonb("task_images").default('{}'), // object mapping taskId to array of images
  taskNotes: jsonb("task_notes").default('{}'), // object mapping taskId to text notes
  comments: text("comments"), // General comments from employee at the end of checklist
  mhdExpiryDate: date("mhd_expiry_date"), // MHD-Check specific: earliest expiry date
  mhdProductDetails: text("mhd_product_details"), // MHD-Check specific: product details
  mhdStockCount: text("mhd_stock_count"), // MHD-Check specific: how much is in stock
  lateShiftDate: date("late_shift_date"), // Spätschicht Mengenformular: selected date
  ballsForTomorrow: integer("balls_for_tomorrow"), // Spätschicht: How many balls for tomorrow
  newBalls: integer("new_balls"), // Spätschicht: How many are new
  lunchShiftDate: date("lunch_shift_date"), // Mittagsschicht Mengenformular: selected date
  ballsForToday: integer("balls_for_today"), // Mittagsschicht: How many balls for today
  redBags: integer("red_bags"), // Liefertaschen zählen: Pizza rote Taschen
  blackBags: integer("black_bags"), // Liefertaschen zählen: Pizza schwarze Taschen
  drinksBags: integer("drinks_bags"), // Liefertaschen zählen: Getränke/Dessert Taschen
  completionDate: date("completion_date"), // Betriebsleiter: When tasks were actually completed
  signature: text("signature"), // Digital signature as base64 PNG (touch devices only)
  submittedAt: timestamp("submitted_at").defaultNow(),
});

// Teig-Produktions-Tabelle für Wochentage (Montag-Sonntag)
// Transactional outbox: one durable delivery record per MHD checklist.
export const mhdMailJobs = pgTable("mhd_mail_jobs", {
  checklistId: varchar("checklist_id").primaryKey().references(() => checklists.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at").defaultNow(),
  lockedUntil: timestamp("locked_until"),
  lockToken: text("lock_token"),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const teigProduction = pgTable("teig_production", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  weekday: integer("weekday").notNull(), // 1=Montag, 2=Dienstag, ..., 7=Sonntag
  store: text("store").notNull(), // JP23, KP5, TS17
  kugelMenge: integer("kugel_menge").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Teig-Produktions-Archiv: historische Werte pro KW/Jahr
export const teigProductionHistory = pgTable("teig_production_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  kw: integer("kw").notNull(),
  year: integer("year").notNull(),
  weekday: integer("weekday").notNull(),
  store: text("store").notNull(),
  kugelMenge: integer("kugel_menge").notNull(),
  savedAt: timestamp("saved_at").defaultNow(),
});

// Inventur-Tabelle für Mengenangaben
export const inventoryItems = pgTable("inventory_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  checklistId: varchar("checklist_id").references(() => checklists.id).notNull(),
  taskId: varchar("task_id").references(() => tasks.id).notNull(),
  quantity: integer("quantity").notNull(),
  unit: text("unit").notNull(), // Stück, Einheit, Karton, Liter, KG
  createdAt: timestamp("created_at").defaultNow(),
});

// Mitarbeiter-Nachrichten an Admin (von allen Bereichen)
export const employeeMessages = pgTable("employee_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  message: text("message").notNull(),
  employeeName: text("employee_name").notNull(),
  storeName: text("store_name").notNull(),
  categoryName: text("category_name"), // Optional: Bereich, aus dem die Nachricht kommt
  imageUrl: text("image_url"), // Optional: Bild-URL aus Object Storage
  createdAt: timestamp("created_at").defaultNow(), // Automatischer Zeitstempel
});

// App-Einstellungen - Passwörter und andere Konfigurationen
export const appSettings = pgTable("app_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  settingKey: text("setting_key").notNull().unique(), // z.B. "app_password", "admin_password"
  settingValue: text("setting_value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Store Whiteboard - Digitales Whiteboard für jeden Store
export const storeWhiteboard = pgTable("store_whiteboard", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  storeName: text("store_name").notNull(), // JP23, KP5, TS17
  message: text("message").notNull(),
  employeeName: text("employee_name").notNull(),
  entryType: text("entry_type").default("info"), // "task" für Aufgaben, "info" für Informationen
  color: text("color").default("yellow"), // Farbe wird automatisch vergeben
  imageUrl: text("image_url"), // Optional: URL zum hochgeladenen Bild
  editedBy: jsonb("edited_by").default('[]'), // Array von Bearbeitern [{name, editedAt}]
  lastEditedAt: timestamp("last_edited_at"), // Zeitstempel der letzten Bearbeitung
  isAdminNote: boolean("is_admin_note").default(false), // Admin-Infos: rot, nur Admin kann löschen/bearbeiten
  createdAt: timestamp("created_at").defaultNow(),
});

// Whiteboard Reads - Tracking wer wann das Whiteboard gelesen hat
export const whiteboardReads = pgTable("whiteboard_reads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeName: text("employee_name").notNull(),
  store: text("store").notNull(), // JP23, KP5, TS17
  shift: text("shift"), // Optional: nur für Kategorien mit useShifts=true
  date: date("date").notNull(), // Datum der Lesebestätigung
  readAt: timestamp("read_at").defaultNow(),
});

// Terminal Quiz Fragen
export const terminalQuizQuestions = pgTable("terminal_quiz_questions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  question: text("question").notNull(),
  answer1: text("answer1").notNull(),
  answer2: text("answer2").notNull(),
  answer3: text("answer3").notNull(),
  correctAnswer: integer("correct_answer").notNull(), // 1, 2 oder 3
  isActive: boolean("is_active").notNull().default(true),
  timesShown: integer("times_shown").notNull().default(0), // Wie oft die Frage angezeigt wurde
  answer1Count: integer("answer1_count").notNull().default(0), // Wie oft Antwort 1 angeklickt wurde
  answer2Count: integer("answer2_count").notNull().default(0),
  answer3Count: integer("answer3_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// Settings - System-weite Einstellungen
export const settings = pgTable("settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(), // Eindeutiger Schlüssel für die Einstellung
  value: boolean("value").notNull().default(false), // Wert der Einstellung
  description: text("description"), // Beschreibung der Einstellung
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCategorySchema = createInsertSchema(categories).omit({
  id: true,
  createdAt: true,
});

export const insertTaskSchema = createInsertSchema(tasks).omit({
  id: true,
  createdAt: true,
});

export const insertChecklistSchema = createInsertSchema(checklists).omit({
  id: true,
  submittedAt: true,
});

export const insertTeigProductionSchema = createInsertSchema(teigProduction).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertInventoryItemSchema = createInsertSchema(inventoryItems).omit({
  id: true,
  createdAt: true,
});

export const insertEmployeeMessageSchema = createInsertSchema(employeeMessages).omit({
  id: true,
  createdAt: true,
});

export const insertStoreWhiteboardSchema = createInsertSchema(storeWhiteboard).omit({
  id: true,
  createdAt: true,
});

export const insertWhiteboardReadSchema = createInsertSchema(whiteboardReads).omit({
  id: true,
  readAt: true,
});

export const insertSettingSchema = createInsertSchema(settings).omit({
  id: true,
  updatedAt: true,
});

export const insertAppSettingSchema = createInsertSchema(appSettings).omit({
  id: true,
  updatedAt: true,
});

export type InsertCategory = z.infer<typeof insertCategorySchema>;
export type Category = typeof categories.$inferSelect;

export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasks.$inferSelect;

export type InsertChecklist = z.infer<typeof insertChecklistSchema>;
export type Checklist = typeof checklists.$inferSelect;

export type InsertTeigProduction = z.infer<typeof insertTeigProductionSchema>;
export type TeigProduction = typeof teigProduction.$inferSelect;

export type TeigProductionHistory = typeof teigProductionHistory.$inferSelect;

export type InsertInventoryItem = z.infer<typeof insertInventoryItemSchema>;
export type InventoryItem = typeof inventoryItems.$inferSelect;

export type InsertEmployeeMessage = z.infer<typeof insertEmployeeMessageSchema>;
export type EmployeeMessage = typeof employeeMessages.$inferSelect;

export type InsertStoreWhiteboard = z.infer<typeof insertStoreWhiteboardSchema>;
export type StoreWhiteboard = typeof storeWhiteboard.$inferSelect;

export type InsertWhiteboardRead = z.infer<typeof insertWhiteboardReadSchema>;
export type WhiteboardRead = typeof whiteboardReads.$inferSelect;

export type InsertSetting = z.infer<typeof insertSettingSchema>;
export type Setting = typeof settings.$inferSelect;

export type InsertAppSetting = z.infer<typeof insertAppSettingSchema>;
export type AppSetting = typeof appSettings.$inferSelect;

export const insertTerminalQuizQuestionSchema = createInsertSchema(terminalQuizQuestions).omit({
  id: true,
  createdAt: true,
  timesShown: true,
  answer1Count: true,
  answer2Count: true,
  answer3Count: true,
});
export type InsertTerminalQuizQuestion = z.infer<typeof insertTerminalQuizQuestionSchema>;
export type TerminalQuizQuestion = typeof terminalQuizQuestions.$inferSelect;

export const cateringDeliverySchema = z.object({
  id: z.string().uuid(),
  store: z.enum(["JP23", "KP5", "TS17"]).optional(),
  vehicle: z.enum(["Auto", "E-Bike"]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Bitte eine gültige Lieferzeit eingeben."),
  itemCount: z.number().int().min(1).max(1000000),
}).strict();
export type CateringDelivery = z.infer<typeof cateringDeliverySchema>;

export const cateringEvents = pgTable("catering_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  date: date("date").notNull(),
  time: text("time").notNull(),
  store: text("store").notNull(),
  address: text("address").notNull(),
  fulfillmentType: text("fulfillment_type").$type<"delivery" | "pickup">().notNull().default("delivery"),
  deliveries: jsonb("deliveries").$type<CateringDelivery[]>().notNull().default(sql`'[]'::jsonb`),
  order: text("order").notNull(),
  notes: text("notes").notNull().default(""),
  contactName: text("contact_name").notNull(),
  contactPhone: text("contact_phone").notNull(),
  email: text("email").notNull().default(""),
  billingAddress: text("billing_address").notNull().default(""),
  paid: boolean("paid").notNull().default(false),
  invoiced: boolean("invoiced").notNull().default(false),
  invoiceNumber: text("invoice_number").notNull().default(""),
  /** Invoice amount in euro cents (gross); null = not entered. */
  invoiceAmountCents: integer("invoice_amount_cents"),
  /** Request came in via the landing page → 10 % discount. */
  fromLandingPage: boolean("from_landing_page").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export const cateringEventInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const parsed = new Date(`${value}T12:00:00Z`);
    return value >= "1900-01-01" && value <= "9999-12-31" && !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Bitte ein gültiges Datum eingeben."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Bitte eine gültige Uhrzeit eingeben."),
  store: z.enum(["JP23", "KP5", "TS17"]),
  fulfillmentType: z.enum(["delivery", "pickup"]).default("delivery"),
  address: z.string().trim().max(2000).default(""),
  deliveries: z.array(cateringDeliverySchema).max(100).refine(rows => rows.length !== 1, "Bitte mindestens zwei Lieferungen anlegen.")
    .refine(rows => new Set(rows.map(row => row.id)).size === rows.length, "Lieferungen müssen eindeutig sein.").default([]),
  order: z.string().trim().min(1).max(10000),
  notes: z.string().trim().max(10000).default(""),
  contactName: z.string().trim().min(1).max(200),
  contactPhone: z.string().trim().min(1).max(80),
  email: z.string().trim().max(254).refine(value => value === "" || z.string().email().safeParse(value).success, "Bitte eine gültige E-Mail-Adresse eingeben.").default(""),
  billingAddress: z.string().trim().max(2000).default(""),
  paid: z.boolean().default(false),
  invoiced: z.boolean(),
  invoiceNumber: z.string().trim().max(100).default(""),
  invoiceAmountCents: z.number().int().min(0).max(100_000_000).nullable().default(null),
  fromLandingPage: z.boolean().default(false),
}).strict().superRefine((value, ctx) => {
  if (value.fulfillmentType === "delivery" && !value.address) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["address"], message: "Bitte eine Lieferadresse eingeben." });
  }
  if (value.invoiced && !value.invoiceNumber) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["invoiceNumber"], message: "Bitte die Rechnungsnummer eingeben." });
  }
  if (value.invoiced && value.invoiceAmountCents == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["invoiceAmountCents"], message: "Bitte den Rechnungsbetrag eingeben." });
  }
});
export type CateringEvent = typeof cateringEvents.$inferSelect;

/** Receipt printers (Star CloudPRNT) – one per store, registered by its first poll. */
export const cateringPrinters = pgTable("catering_printers", {
  store: text("store").primaryKey(),
  mac: text("mac").notNull().default(""),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
});

/** Catering print jobs waiting for / handed to a store's receipt printer. */
export const cateringPrintJobs = pgTable("catering_print_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  store: text("store").notNull(),
  eventId: varchar("event_id").notNull(),
  shift: text("shift").notNull(),
  status: text("status").$type<"pending" | "printing" | "done" | "failed" | "expired">().notNull().default("pending"),
  message: text("message").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  fetchedAt: timestamp("fetched_at"),
  finishedAt: timestamp("finished_at"),
});

// Append-only: a new revision never changes the original checklist or earlier notes.
export const checklistReviews = pgTable('checklist_reviews', {
  id: text('id').primaryKey(),
  date: date('date').notNull(),
  store: text('store').notNull(),
  categoryId: text('category_id').notNull(),
  shiftType: text('shift_type').notNull(),
  revision: integer('revision').notNull(),
  details: jsonb('details').$type<import('./checklist-reviews').ReviewFields>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const dailyDoughChecks = pgTable('daily_dough_checks', {
  date: date('date').notNull(),
  store: text('store').notNull(),
  checked: boolean('checked').notNull(),
  adjustment: text('adjustment').notNull(),
  author: text('author').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.date, table.store] })]);

export const accessSessions = pgTable('access_sessions', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  roleKey: text('role_key'),
  roleExpiresAt: timestamp('role_expires_at', { withTimezone: true }),
  role: text('role'),
});
export const accessLimits = pgTable('access_limits', {
  id: text('id').primaryKey(),
  attempts: integer('attempts').notNull(),
  untilTime: timestamp('until_time', { withTimezone: true }).notNull(),
});
