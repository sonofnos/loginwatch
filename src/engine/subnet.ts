import { isIPv4, isIPv6 } from "node:net";

/** /24 for IPv4, /48 for IPv6: roughly what one operator controls. */
export function subnetOf(ip: string): string {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIPv4(v4)) return v4.split(".").slice(0, 3).join(".");
  if (!isIPv6(ip)) throw new RangeError("not an IP address");
  const [head = "", tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return groups.slice(0, 3).map((g) => parseInt(g, 16).toString(16)).join(":");
}
