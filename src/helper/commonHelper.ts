const normalizeEmail = (email: string | null | undefined): string => {
  if (!email) {
    return '';
  }
  return email.toLowerCase().trim();
};

const normalizePhone = (phone: string | null | undefined): string => {
  if (!phone) {
    return '';
  }
  return phone.replace(/\D/g, '');
};

export { normalizeEmail, normalizePhone };
