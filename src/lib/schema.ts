import { z } from 'zod';

export const SCENES = {
  greet: '挨拶', intro: '自己紹介', repair: '聞き返し・通訳', confirm: '返事・確認', number: '数字・人数', time: '時刻・集合',
  schedule: '日程', move: '移動', food: '食事', money: '支払い', univ: '大学・研究', visit: '受付・見学', hospital: '病院・スタッフ',
  device: '機器', thanks: 'お礼・別れ',
} as const;
export type Scene = keyof typeof SCENES;
const sceneKeys = Object.keys(SCENES) as [Scene, ...Scene[]];

export const VERIFICATION = ['unverified', 'native-verified'] as const;
const Verification = z.enum(VERIFICATION);
const exprId = z.string().regex(/^km-\d{4}$/);
const text = z.string().trim().min(1);

export const ExpressionSchema = z.strictObject({
  id: exprId,
  mode: z.enum(['speak', 'listen']),
  scene: z.enum(sceneKeys),
  introducedDay: z.number().int().min(1).max(45),
  importance: z.number().int().min(1).max(3),
  speaker: z.enum(['any', 'male', 'female']),
  ja: text, jaSpeech: text.optional(),
  km: text, kmSpeech: text.optional(),
  kana: text,
  cue: text.optional(), cueSpeech: text.optional(),
  note: text.optional(),
  scope: z.enum(['general', 'staff-exchange']),
  clinicQuestion: z.boolean(),
  basis: z.strictObject({ type: z.enum(['ai-draft', 'pattern-checked', 'native-speaker']), note: text, url: z.url().optional() }),
  languageStatus: Verification,
  audioStatus: Verification,
  related: z.array(exprId),
});

export const DialogueSchema = z.strictObject({
  id: z.string().regex(/^dlg-\d{2}$/),
  day: z.number().int().min(1).max(45),
  partnerRole: text, scene: text,
  lines: z.array(z.strictObject({ role: z.enum(['partner', 'learner']), expr: exprId, altFemale: exprId.optional() })).min(3),
});

export const DaySchema = z.strictObject({
  day: z.number().int().min(1).max(45),
  title: text, goal: text, goalSpeech: text.optional(),
  scene: text, sceneSpeech: text.optional(),
  mission: text, missionSpeech: text.optional(),
  importance: z.number().int().min(1).max(3),
  newExpressions: z.array(exprId),
  drill: z.array(exprId).min(1),
  dialogue: z.string(),
  substitutions: z.array(z.string()),
  conversationPractice: z.strictObject({ partnerQuestions: z.array(exprId).min(1), learnerTasks: z.array(text).min(1) }).optional(),
});

export const SubstitutionSchema = z.strictObject({
  id: z.string().regex(/^sub-\d{2}$/),
  day: z.number().int().min(1).max(45),
  label: text, frame: text, explanation: text,
  items: z.array(z.union([
    z.strictObject({ expr: exprId }),
    z.strictObject({
      id: z.string().regex(/^sub-\d{2}-v\d+$/), ja: text, jaSpeech: text.optional(), km: text, kmSpeech: text.optional(), kana: text,
      languageStatus: Verification, audioStatus: Verification,
    }),
  ])).min(2),
});

export const PromptSchema = z.strictObject({ id: text, ja: text });

const file = <K extends string, T extends z.ZodType>(k: K, t: T) =>
  z.strictObject({ contentVersion: z.number().int(), [k]: z.array(t) } as { contentVersion: z.ZodNumber } & Record<K, z.ZodArray<T>>);
export const ExpressionsFile = file('expressions', ExpressionSchema);
export const DialoguesFile = file('dialogues', DialogueSchema);
export const DaysFile = file('days', DaySchema);
export const SubstitutionsFile = file('substitutions', SubstitutionSchema);
export const PromptsFile = file('prompts', PromptSchema);

export type Expression = z.infer<typeof ExpressionSchema>;
export type Dialogue = z.infer<typeof DialogueSchema>;
export type Day = z.infer<typeof DaySchema>;
export type Substitution = z.infer<typeof SubstitutionSchema>;
export type Prompt = z.infer<typeof PromptSchema>;
export type SubVariant = Extract<Substitution['items'][number], { id: string }>;

export interface Content {
  expressions: Expression[]; dialogues: Dialogue[]; days: Day[]; substitutions: Substitution[]; prompts: Prompt[];
}

/** 音源台帳。機械検査と人による確認を別々に持つ。 */
export const ManifestEntrySchema = z.strictObject({
  key: text, lang: z.enum(['ja', 'km']), speed: z.enum(['normal', 'slow']), text: text, day: z.number().int(),
  file: text, bytes: z.number().int().positive(), duration: z.number().positive(),
  kind: z.enum(['synthetic', 'recorded']), source: text, inputHash: text,
  machineCheck: z.enum(['passed', 'failed']),
  asrText: z.string().optional(), asrCer: z.number().optional(),
  /** クメール語のみ。1文字あたりの対数確率。0に近いほど、教材の文どおりに聞き取れた。 */
  asrScore: z.number().optional(),
  humanCheck: z.enum(['unverified', 'native-verified']),
});
export const ManifestSchema = z.strictObject({
  manifestVersion: z.literal(1), generatedAt: z.string(),
  sources: z.record(z.string(), z.strictObject({ name: text, version: text, license: text, licenseUrl: z.string(), attribution: text, url: z.string() })),
  entries: z.array(ManifestEntrySchema),
});
/** 聞き取り直しで音の形が大きく違ったクメール語音声。母語話者に優先して確認してもらう。 */
export const DOUBTFUL_CER = 0.4;
export const isDoubtful = (e: { lang: string; kind: string; humanCheck: string; asrCer?: number | undefined }) =>
  e.lang === 'km' && e.kind === 'synthetic' && e.humanCheck !== 'native-verified' && (e.asrCer ?? 0) > DOUBTFUL_CER;
export type Manifest = z.infer<typeof ManifestSchema>;
export type ManifestEntry = z.infer<typeof ManifestEntrySchema>;
