import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { AppModule } from '../app.module';
import {
  ActionItem,
  AlertType,
} from '../modules/action-item/entities/action-item.entity';

/** Test descriptions from the user's Current Shift submissions. */
const TEST_DESCRIPTIONS = [
  'He was not eating anything today.',
  'He was not eating anything today',
  'He was not obeying anything today, every time when I started to make him eat he refused.',
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const actionItemRepo = app.get<Repository<ActionItem>>(
    getRepositoryToken(ActionItem),
  );

  const rows = await actionItemRepo.find({
    where: {
      alertType: AlertType.NEW_BEHAVIOR_PRESENTED,
      details: In(TEST_DESCRIPTIONS),
    },
    select: ['id', 'details', 'visitId', 'createdAt'],
  });

  if (rows.length === 0) {
    console.log('No matching new-behavior reports found.');
    await app.close();
    return;
  }

  console.log(`Found ${rows.length} new-behavior report(s) to delete:`);
  for (const row of rows) {
    console.log(`  - ${row.id}: ${row.details?.slice(0, 60)}...`);
  }

  await actionItemRepo.delete(rows.map((row) => row.id));

  console.log(`Done. Deleted ${rows.length} new-behavior report(s).`);
  await app.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
