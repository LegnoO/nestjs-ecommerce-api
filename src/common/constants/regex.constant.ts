/**
 * - Ít nhất 1 chữ cái thường (?=.*[a-z])
 * - Ít nhất 1 chữ cái in hoa (?=.*[A-Z])
 * - Ít nhất 1 chữ số (?=.*\d)
 */
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;
