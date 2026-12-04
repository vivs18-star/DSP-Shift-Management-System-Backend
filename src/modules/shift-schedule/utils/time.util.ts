import { BadRequestException } from '@nestjs/common';

export function normalizeScheduleTimeValue(time: string): string {
  if (!time?.trim()) {
    throw new BadRequestException('Time value is required');
  }

  if (time.includes('T')) {
    const date = new Date(time);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid time value: ${time}`);
    }
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) {
    throw new BadRequestException(
      `Invalid time format "${time}". Use HH:mm (e.g. 08:00).`,
    );
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    throw new BadRequestException(`Invalid time value: ${time}`);
  }

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
