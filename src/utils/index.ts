/* eslint-disable no-plusplus */
import { randomBytes, randomInt } from 'crypto';
import { PhoneNumberFormat, PhoneNumberUtil } from 'google-libphonenumber';
import { customAlphabet } from 'nanoid';
import { z } from 'zod';

import { ENVIRONMENT } from '../constants';

export const toBase64 = (value: string) => {
  return Buffer.from(value).toString('base64');
};

export const generateOTP = () => randomInt(100000, 999999).toString();

export const splitPhoneNumber = (phoneNumber: string) => {
  const phoneUtil = PhoneNumberUtil.getInstance();
  try {
    const parsedNumber = phoneUtil.parse(phoneNumber, '');
    const countryCode = `+${parsedNumber.getCountryCode()?.toString()}`;
    const formattedPhoneNumber = phoneUtil.format(parsedNumber, PhoneNumberFormat.E164).replace(countryCode, '');
    return {
      phoneCountryCode: countryCode,
      phoneNumber: formattedPhoneNumber,
    };
  } catch {
    return { phoneCountryCode: '', phoneNumber };
  }
};

export function isValidPhoneNumber(phoneNumber: string): boolean {
  const phoneUtil = PhoneNumberUtil.getInstance();
  try {
    const parsedNumber = phoneUtil.parseAndKeepRawInput(phoneNumber);
    return phoneUtil.isValidNumber(parsedNumber);
  } catch {
    return false;
  }
}

export function isValidEmail(email: string): boolean {
  return z.string().email().safeParse(email).success;
}

export const generateRandomBytes = (length: number) => {
  const cryptoObject = typeof global !== 'undefined' && global.crypto;
  const byteArray = new Uint8Array(length);
  if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
    cryptoObject.getRandomValues(byteArray);
  } else {
    for (let i = 0; i < length; i++) {
      byteArray[i] = Math.floor(256 * Math.random());
    }
  }

  return byteArray;
};

export const generateNewId = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const maxMultiple = Math.floor(256 / chars.length) * chars.length;
  let id = '';

  while (id.length < 20) {
    const randomBytesTemp = generateRandomBytes(40);

    for (let i = 0; i < randomBytesTemp.length; ++i) {
      if (id.length < 20 && randomBytesTemp[i] < maxMultiple) {
        id += chars.charAt(randomBytesTemp[i] % chars.length);
      }
    }
  }

  return id;
};

export const toStringValue = (value: unknown) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

export const generateSecureRandomString = (length = 5) => {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const max = 256 - (256 % charset.length); // Ensures even distribution
  let result = '';
  while (result.length < length) {
    const byte = randomBytes(1)[0];
    if (byte < max) {
      result += charset[byte % charset.length];
    }
  }
  return result;
};

export const trimmer = (data: any): any => {
  if (typeof data === 'string') {
    return data.trim();
  }
  if (Array.isArray(data)) {
    return data.map(item => trimmer(item));
  }
  if (typeof data === 'object' && data !== null) {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, trimmer(value)]));
  }
  return data;
};

export const getNodeEnv = () => {
  return process.env.NODE_ENV || ENVIRONMENT.LOCAL;
};

/**
 * Short, human-quotable public id: `<PREFIX>-A1B2C3`.
 *
 * Six characters of a 36-symbol alphabet, so ~2.2 billion values per prefix -
 * fine for ids a person reads out, not a substitute for a UUID on anything
 * high-volume or guess-sensitive.
 */
export const createPrefixedId = (prefix = 'MBL'): string => {
  const nanoId6 = customAlphabet('1234567890abcdefghijklmnopqrstuvwxyz', 6);
  return `${prefix}-${nanoId6().toLocaleUpperCase()}`;
};

export const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message);
  }
  return JSON.stringify(error) ?? 'An unknown error occurred';
};
