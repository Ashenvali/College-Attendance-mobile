import {
  pgTable, uuid, text, timestamp, boolean, integer, index,
} from 'drizzle-orm/pg-core';
import { users } from './schema';

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  email: text('email').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  used: boolean('used').default(false).notNull(),
  attempts: integer('attempts').default(0).notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('password_reset_tokens_user_id_idx').on(t.userId),
  index('password_reset_tokens_token_hash_idx').on(t.tokenHash),
  index('password_reset_tokens_expires_at_idx').on(t.expiresAt),
]);
