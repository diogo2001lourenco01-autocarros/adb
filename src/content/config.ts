import { defineCollection, z } from 'astro:content';

const radar = defineCollection({
  type: 'content',
  schema: z.object({
    id: z.string(),
    title: z.string(),
    date: z.coerce.date(),
    category: z.string().default('Artigo'),
    author: z.string().default('Autocarros de Braga'),
    cover: z.string(),
    excerpt: z.string().optional(),
  }),
});

export const collections = { radar };