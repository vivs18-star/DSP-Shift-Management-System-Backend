import { NestFactory } from '@nestjs/core';

import { SHIFT_STATUS } from '@common/constants';

import { AppModule } from '../app.module';
import { Visit } from '../modules/visit/entities/visit.entity';
import { VisitService } from '../modules/visit/visit.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const visitRepository = app.get<Repository<Visit>>(getRepositoryToken(Visit));
  const visitService = app.get(VisitService);

  const runningVisits = await visitRepository.find({
    where: { status: SHIFT_STATUS.RUNNING },
    select: ['id', 'status', 'dspId', 'clientId', 'startedAt'],
  });

  if (runningVisits.length === 0) {
    console.log('No RUNNING shifts found.');
    await app.close();
    return;
  }

  console.log(`Found ${runningVisits.length} RUNNING shift(s). Deleting...`);

  for (const visit of runningVisits) {
    await visitService.remove(visit.id);
    console.log(`Deleted shift ${visit.id}`);
  }

  console.log(`Done. Removed ${runningVisits.length} RUNNING shift(s).`);
  await app.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
