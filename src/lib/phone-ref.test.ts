import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPhoneAlias, nationalDigits, openPhoneRef, phoneAlias, phoneRef } from './phone-ref';
import { employeeCodeOf, fullPhoneQuery, maskEmail, maskName, maskPhone, maskPhonesInText } from './fields';

describe('phone references', () => {
  beforeEach(() => vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', 'k'.repeat(32)));
  afterEach(() => vi.unstubAllEnvs());

  it('seals the number so the browser cannot read it, and opens it on the server until it expires', () => {
    const ref = phoneRef('+919876543210', 'customer', 42, 1_000_000)!;
    expect(ref).not.toContain('9876');
    expect(Buffer.from(ref, 'base64url').toString('latin1')).not.toContain('9876543210');
    expect(openPhoneRef(ref, 1_000_000)).toMatchObject({ phone: '+919876543210', kind: 'customer', id: '42' });
    expect(openPhoneRef(ref, 1_000_000 + 13 * 3600_000)).toBeNull();
    expect(openPhoneRef(ref.slice(0, -2) + 'AA', 1_000_000)).toBeNull();
    expect(openPhoneRef('nonsense')).toBeNull();
    // Two references to the same number differ (random IV), so they cannot be compared to find a number.
    expect(phoneRef('+919876543210', 'customer', 42)).not.toBe(phoneRef('+919876543210', 'customer', 42));
  });

  it('gives a stable alias for matching, without the number', () => {
    expect(phoneAlias('+919876543210')).toBe(phoneAlias('+919876543210'));
    expect(phoneAlias('+919876543210')).not.toBe(phoneAlias('+919876543211'));
    expect(phoneAlias('+919876543210')).not.toContain('9876');
    expect(isPhoneAlias(phoneAlias('+919876543210'))).toBe(true);
    expect(nationalDigits('+91 98765 43210')).toBe('9876543210');
  });

  it('has no references without a server key', () => {
    vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', '');
    vi.stubEnv('ADMIN_SSO_SECRET', '');
    expect(phoneRef('+919876543210', 'customer', 1)).toBeNull();
  });
});

describe('customer field masks', () => {
  it('masks like Hemparshwa OS', () => {
    expect(maskPhone('+919876543210', 'masked')).toBe('98•••••210');
    expect(maskPhone('9876543210', 'hidden')).toBeNull();
    expect(maskPhone('9876543210', 'visible')).toBe('9876543210');
    expect(maskEmail('asha@example.com', 'masked')).toBe('a•••@example.com');
    expect(maskName('Asha Rao Kumar', 'masked')).toBe('Asha K.');
    expect(maskName('Asha', 'hidden')).toBeNull();
    // A name that is really a phone number never shows the number.
    expect(maskName('9876543210', 'masked')).toBe('98•••••210');
    expect(maskName('919876543210', 'masked')).toBe('98•••••210');
    expect(maskName('Ravi 98765-43210', 'masked')).toBe('Ravi 9.');
    expect(maskName('Asha', 'masked')).toBe('Asha');
    expect(maskPhonesInText('9876543210 this is her WhatsApp', 'masked')).toBe('98•••••210 this is her WhatsApp');
    expect(maskPhonesInText('call +91 98765-43210', 'hidden')).toBe('call •••');
    expect(maskPhonesInText('bill 4500, invoice 123456789012', 'masked')).toBe('bill 4500, invoice 123456789012');
    expect(maskPhonesInText('9876543210', 'visible')).toBe('9876543210');
  });
  it('only takes a full number as a phone search', () => {
    expect(fullPhoneQuery('98765 43210')).toBe('9876543210');
    expect(fullPhoneQuery('+91 9876543210')).toBe('9876543210');
    expect(fullPhoneQuery('98765')).toBeNull();
    expect(fullPhoneQuery('Asha')).toBeNull();
  });
  it('reads the Employee ID from the OS user id', () => {
    expect(employeeCodeOf('U-DBYA0011')).toBe('DBYA0011');
    expect(employeeCodeOf('U-DBYAYJ')).toBe('DBYAYJ');
    expect(employeeCodeOf('U-')).toBeNull();
    expect(employeeCodeOf(null)).toBeNull();
  });
});
