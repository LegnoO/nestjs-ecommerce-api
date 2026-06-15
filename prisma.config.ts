import { defineConfig, env } from 'prisma/config';
import 'dotenv/config';

export default defineConfig({
  schema: 'src/providers/prisma/schema.prisma',
  migrations: {
    path: 'src/providers/prisma/migrations',
    seed: 'tsx src/providers/prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
