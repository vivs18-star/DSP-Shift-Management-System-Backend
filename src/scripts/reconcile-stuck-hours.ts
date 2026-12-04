import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { VisitService } from '../modules/visit/visit.service';

async function main() {
  const args = process.argv.slice(2);
  let actorUserId: string | undefined;
  const visitIds: string[] = [];

  for (const arg of args) {
    if (arg.startsWith('--actor=')) {
      actorUserId = arg.split('=')[1];
    } else {
      visitIds.push(arg);
    }
  }

  if (visitIds.length === 0) {
    console.error(
      'Usage: npm run reconcile:hours -- [--actor=<userId>] <visitId> [visitId...]',
    );
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const visitService = app.get(VisitService);

  for (const visitId of visitIds) {
    await visitService.reconcileAvailableHoursDeduction(visitId, actorUserId);
    console.log(`Reconciled visit ${visitId}`);
  }

  await app.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
