import { z } from 'zod';

export const CharacterScopeSchema = z.enum(['brand', 'episode']);
export type CharacterScope = z.infer<typeof CharacterScopeSchema>;

export const CharacterSourceSchema = z.enum(['manual', 'ai']);
export type CharacterSource = z.infer<typeof CharacterSourceSchema>;

export const CharacterSchema = z.object({
  id: z.string().min(1),
  brandId: z.string().min(1),
  episodeId: z.string().min(1).nullable().optional(),
  scope: CharacterScopeSchema,
  source: CharacterSourceSchema.default('manual'),
  name: z.string().min(1).max(120),
  flowAssetTitle: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  defaultOutfit: z.string().max(300).default(''),
  referenceImageKey: z.string().max(500).nullable().optional(),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
});

export type Character = z.infer<typeof CharacterSchema>;

export const CharacterSuggestionSchema = z.object({
  name: z.string().min(1).max(120),
  flowAssetTitle: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  defaultOutfit: z.string().max(300).default(''),
  scope: CharacterScopeSchema.default('episode'),
});

export type CharacterSuggestion = z.infer<typeof CharacterSuggestionSchema>;

export const CreateCharacterInputSchema = z.object({
  scope: CharacterScopeSchema.default('brand'),
  source: CharacterSourceSchema.default('manual'),
  episodeId: z.string().min(1).nullable().optional(),
  name: z.string().min(1).max(120),
  flowAssetTitle: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  defaultOutfit: z.string().max(300).default(''),
  referenceImageKey: z.string().max(500).nullable().optional(),
});

export type CreateCharacterInput = z.infer<typeof CreateCharacterInputSchema>;

export const UpdateCharacterInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  flowAssetTitle: z.string().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  defaultOutfit: z.string().max(300).optional(),
  scope: CharacterScopeSchema.optional(),
  episodeId: z.string().min(1).nullable().optional(),
  referenceImageKey: z.string().max(500).nullable().optional(),
});

export type UpdateCharacterInput = z.infer<typeof UpdateCharacterInputSchema>;
