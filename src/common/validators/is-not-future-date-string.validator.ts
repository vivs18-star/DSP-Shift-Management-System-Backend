import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

@ValidatorConstraint({ name: 'isNotFutureDateString', async: false })
export class IsNotFutureDateStringConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null || value === '') {
      return true;
    }
    if (typeof value !== 'string') {
      return false;
    }
    const dateKey = value.trim().slice(0, 10);
    if (!DATE_ONLY_PATTERN.test(dateKey)) {
      return true;
    }
    const todayKey = new Date().toISOString().slice(0, 10);
    return dateKey <= todayKey;
  }

  defaultMessage(): string {
    return 'Date of birth cannot be in the future';
  }
}

export function IsNotFutureDateString(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName as string,
      options: validationOptions,
      constraints: [],
      validator: IsNotFutureDateStringConstraint,
    });
  };
}
