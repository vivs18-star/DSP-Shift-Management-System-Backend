import { InternalServerErrorException } from '@nestjs/common';

export function generateSocketId(userId: string | undefined) {
  if (!userId)
    throw new InternalServerErrorException('Error In Socket Generation.');
  else return `user-${userId}-socket`;
}
