import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  CreateMedicationLogEntryDto,
  CreateMedSupportSessionDto,
  MedicationLogDateQueryDto,
} from './dto/medication-support.dto';
import { MedicationSupportService } from './medication-support.service';
import {
  MedSupportSession,
  MedSupportSessionGuard,
} from './med-support-session.guard';
import type { MedSupportSessionPayload } from './med-support-session.types';

@ApiTags('Medication Support Public')
@Controller('medication-support/public')
export class MedicationSupportPublicController {
  constructor(
    private readonly medicationSupportService: MedicationSupportService,
  ) {}

  @Post(':accessToken/session')
  @ApiOperation({ summary: 'Unlock shared medication support link' })
  createSession(
    @Param('accessToken') accessToken: string,
    @Body() dto: CreateMedSupportSessionDto,
  ) {
    return this.medicationSupportService.createPublicSession(accessToken, dto);
  }

  @Get(':accessToken/today')
  @UseGuards(MedSupportSessionGuard)
  @ApiOperation({
    summary:
      'Get the medication log for shared link (today by default, or ?date=YYYY-MM-DD)',
  })
  @ApiQuery({ name: 'date', required: false, example: '2026-08-20' })
  getToday(
    @Param('accessToken') accessToken: string,
    @MedSupportSession() session: MedSupportSessionPayload,
    @Query() query: MedicationLogDateQueryDto,
  ) {
    return this.medicationSupportService.getTodayPublic(
      accessToken,
      session,
      query.date,
    );
  }

  @Get(':accessToken/print')
  @UseGuards(MedSupportSessionGuard)
  @ApiOperation({
    summary: 'Printable payload for a log day (today by default)',
  })
  @ApiQuery({ name: 'date', required: false, example: '2026-08-20' })
  getPrint(
    @Param('accessToken') accessToken: string,
    @MedSupportSession() session: MedSupportSessionPayload,
    @Query() query: MedicationLogDateQueryDto,
  ) {
    return this.medicationSupportService.getPrintPayload(
      accessToken,
      session,
      query.date,
    );
  }

  @Post(':accessToken/entries')
  @UseGuards(MedSupportSessionGuard)
  @ApiOperation({ summary: 'Append a medication log entry' })
  createEntry(
    @Param('accessToken') accessToken: string,
    @MedSupportSession() session: MedSupportSessionPayload,
    @Body() dto: CreateMedicationLogEntryDto,
  ) {
    return this.medicationSupportService.createPublicEntry(
      accessToken,
      session,
      dto,
    );
  }

  @Patch(':accessToken/entries/:entryId')
  @UseGuards(MedSupportSessionGuard)
  @ApiOperation({ summary: 'Update a medication log entry you added' })
  updateEntry(
    @Param('accessToken') accessToken: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @MedSupportSession() session: MedSupportSessionPayload,
    @Body() dto: CreateMedicationLogEntryDto,
  ) {
    return this.medicationSupportService.updatePublicEntry(
      accessToken,
      session,
      entryId,
      dto,
    );
  }

  @Delete(':accessToken/entries/:entryId')
  @UseGuards(MedSupportSessionGuard)
  @ApiOperation({ summary: 'Delete a medication log entry you added' })
  deleteEntry(
    @Param('accessToken') accessToken: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @MedSupportSession() session: MedSupportSessionPayload,
  ) {
    return this.medicationSupportService.deletePublicEntry(
      accessToken,
      session,
      entryId,
    );
  }
}
