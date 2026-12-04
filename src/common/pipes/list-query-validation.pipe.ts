import { ValidationPipe } from '@nestjs/common';

/** Shared ValidationPipe for list endpoints (matches global pipe in main.ts). */
export const listQueryValidationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
