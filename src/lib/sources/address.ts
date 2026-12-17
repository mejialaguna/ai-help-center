import { BlockList, isIP } from 'node:net';

/**
 * Addresses the server must never fetch from. A visitor controls the URL, so
 * without this list they could make the server read its own admin ports, a
 * cloud metadata service (169.254.169.254), or other hosts on the private
 * network. That attack is called server-side request forgery (SSRF).
 */
const blocked = new BlockList();

const IPV4_RANGES: [string, number][] = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
];

const IPV6_RANGES: [string, number][] = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64: can embed a private IPv4 address
  ['100::', 64], // discard
  ['2001::', 32], // Teredo: can embed a private IPv4 address
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4: can embed a private IPv4 address
  ['fc00::', 7], // unique local (private)
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
];

// An IPv4-mapped IPv6 address (::ffff:127.0.0.1) is checked against the IPv4
// ranges by BlockList itself, so it needs no range of its own here.
for (const [network, prefix] of IPV4_RANGES) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of IPV6_RANGES) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** True only for a valid IP address on the public internet. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 0) {
    return false;
  }
  return !blocked.check(address, version === 4 ? 'ipv4' : 'ipv6');
}
