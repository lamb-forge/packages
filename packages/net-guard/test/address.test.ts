import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  embeddedIPv4,
  ipv6Groups,
  isIpLiteral,
  isPrivateAddress,
  isPublicAddress,
  parseLegacyIPv4,
} from '../src';

describe('isPrivateAddress', () => {
  /* special-purpose ranges and IPv6 forms that carry them */
  const privateOnes = [
    '0.0.0.0',
    '10.1.2.3',
    '10.96.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.8',
    '192.0.2.10',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '[::1]',
    '[::]',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:a00:1',
    '::ffff:a01:203',
    '::ffff:169.254.169.254',
    '::ffff:a9fe:a9fe',
    '::FFFF:A9FE:A9FE',
    '0:0:0:0:0:ffff:a9fe:a9fe',
    '0000:0000:0000:0000:0000:ffff:a9fe:a9fe',
    '::a9fe:a9fe',
    '::127.0.0.1',
    '64:ff9b::10.0.0.1',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b:1::1',
    '100::1',
    'fc00::1',
    'fd00::',
    'fd00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%eth0',
    'FE80::1%25eth0',
    'febf::1',
    'fec0::1',
    'ff02::1',
    '2001::1',
    '2001:db8::1',
    '2002:0a00:0001::1',
    '2002:a9fe:a9fe::',
    '2002:a9fe:a9fe::1',
    '3fff::1',
    'not-an-ip',
    'localhost',
    '',
  ];
  for (const ip of privateOnes) {
    it(`refuses ${JSON.stringify(ip)}`, () => assert.equal(isPrivateAddress(ip), true));
  }

  const publicOnes = [
    '1.1.1.1',
    '8.8.8.8',
    '93.184.215.14',
    '142.250.1.1',
    '100.63.255.255',
    '100.128.0.1',
    '172.15.0.1',
    '172.32.0.1',
    '192.0.1.1',
    '198.17.0.1',
    '198.20.0.1',
    '223.255.255.254',
    '2606:4700:4700::1111',
    '2a01:4f8::1',
    '[2a01:4f8::1]',
    '::ffff:1.1.1.1',
    '::ffff:101:101',
    '::ffff:8.8.8.8',
    '64:ff9b::8.8.8.8',
    '2002:0808:0808::1',
  ];
  for (const ip of publicOnes) {
    it(`allows ${ip}`, () => {
      assert.equal(isPrivateAddress(ip), false);
      assert.equal(isPublicAddress(ip), true);
    });
  }

  it('legacy IPv4 spellings are not IP addresses here: refused (fail closed)', () => {
    for (const s of ['2130706433', '0177.0.0.1', '0x7f.1', '127.1', '0x7f000001', '017700000001']) {
      assert.equal(isPrivateAddress(s), true, s);
    }
  });

  it('garbage that looks like IPv6 is refused', () => {
    for (const s of ['::ffff:zzzz:1', '1:2:3:4:5:6:7:8:9', ':::', 'fe80::1%']) {
      assert.equal(isPrivateAddress(s), true, s);
    }
  });
});

describe('IPv6 parsing', () => {
  it('ipv6Groups expands, folds an IPv4 tail, drops the zone', () => {
    assert.deepEqual(ipv6Groups('::ffff:169.254.169.254'), [0, 0, 0, 0, 0, 0xffff, 0xa9fe, 0xa9fe]);
    assert.deepEqual(ipv6Groups('[fe80::1%eth0]'), [0xfe80, 0, 0, 0, 0, 0, 0, 1]);
    assert.equal(ipv6Groups('1.2.3.4'), null);
    assert.equal(ipv6Groups('nope'), null);
  });

  it('embeddedIPv4 reads mapped, compatible, NAT64 and 6to4', () => {
    assert.equal(embeddedIPv4('::ffff:a9fe:a9fe'), '169.254.169.254');
    assert.equal(embeddedIPv4('::a9fe:a9fe'), '169.254.169.254');
    assert.equal(embeddedIPv4('64:ff9b::a9fe:a9fe'), '169.254.169.254');
    assert.equal(embeddedIPv4('2002:a9fe:a9fe::'), '169.254.169.254');
    assert.equal(embeddedIPv4('::1'), null);
    assert.equal(embeddedIPv4('2606:4700:4700::1111'), null);
  });

  it('isIpLiteral', () => {
    assert.equal(isIpLiteral('[::1]'), true);
    assert.equal(isIpLiteral('fe80::1%eth0'), true);
    assert.equal(isIpLiteral('1.2.3.4'), true);
    assert.equal(isIpLiteral('127.1'), false);
    assert.equal(isIpLiteral('example.com'), false);
  });
});

describe('parseLegacyIPv4 (inet_aton spellings)', () => {
  const cases: Array<[string, string | null]> = [
    ['2130706433', '127.0.0.1'],
    ['0177.0.0.1', '127.0.0.1'],
    ['0x7f.1', '127.0.0.1'],
    ['127.1', '127.0.0.1'],
    ['0x7f000001', '127.0.0.1'],
    ['2852039166', '169.254.169.254'],
    ['0xa9.0xfe.0xa9.0xfe', '169.254.169.254'],
    ['0251.0376.0251.0376', '169.254.169.254'],
    ['169.254.43518', '169.254.169.254'],
    ['0', '0.0.0.0'],
    ['127.0.0.1.', '127.0.0.1'],
    ['1.2.3.4', '1.2.3.4'],
    ['256.1.1.1', null],
    ['4294967296', null],
    ['1.2.3.4.5', null],
    ['08.1.1.1', null],
    ['example.com', null],
    ['1e3', null],
  ];
  for (const [text, want] of cases) {
    it(`${text} -> ${want}`, () => assert.equal(parseLegacyIPv4(text), want));
  }
});
