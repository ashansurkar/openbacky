import { BlockList, isIP } from 'node:net';
import { lookup } from 'node:dns';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { NodeHttpHandler } from '@smithy/node-http-handler';

const privateNetworks = new BlockList();
const privateV6Networks = new BlockList();
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['192.0.0.0',24],['192.0.2.0',24],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) privateNetworks.addSubnet(address,prefix,'ipv4');
for (const [address, prefix] of [['::',128],['::1',128],['::ffff:0:0',96],['fc00::',7],['fe80::',10],['ff00::',8],['2001:db8::',32]]) privateV6Networks.addSubnet(address,prefix,'ipv6');
export const isPrivateAddress = address => isIP(address) === 6 ? privateV6Networks.check(address,'ipv6') : privateNetworks.check(address,'ipv4');
const invalid = message => Object.assign(new Error(message), { status: 400 });
function allowlisted(origin) { return (process.env.STORAGE_ENDPOINT_ALLOWLIST || '').split(',').map(x=>x.trim()).includes(origin); }

export function validateEndpoint(value) {
  let url; try { url = new URL(value); } catch { throw invalid('Enter a valid storage endpoint URL.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw invalid('Use an endpoint origin without credentials, path, query, or fragment.');
  const allowed = allowlisted(url.origin);
  if (url.protocol !== 'https:' && !allowed) throw invalid('Storage endpoints require HTTPS. Private HTTP endpoints must be allowlisted by the server administrator.');
  const host = url.hostname.replace(/^\[|\]$/g,'');
  if ((host === 'localhost' || host.endsWith('.localhost') || (isIP(host) && isPrivateAddress(host))) && !allowed) throw invalid('Private storage endpoints must be explicitly allowlisted on the server.');
  return url.origin;
}

export function storageRequestHandler(endpoint) {
  const approved = endpoint ? new URL(validateEndpoint(endpoint)) : null;
  const privateHost = approved && allowlisted(approved.origin) ? approved.hostname.replace(/^\[|\]$/g,'') : null;
  function guardedLookup(hostname, options, callback) {
    lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err);
      if (!addresses.length || (hostname !== privateHost && addresses.some(item=>isPrivateAddress(item.address)))) return callback(invalid('Storage hostname resolves to a private or reserved address.'));
      const family = typeof options === 'number' ? options : options.family;
      const candidates = family ? addresses.filter(item=>item.family===family) : addresses;
      if (!candidates.length) return callback(invalid('Storage hostname has no compatible address.'));
      if (options.all) callback(null,candidates); else callback(null,candidates[0].address,candidates[0].family);
    });
  }
  return new NodeHttpHandler({ connectionTimeout:10000, requestTimeout:120000, httpAgent:new HttpAgent({keepAlive:true,lookup:guardedLookup}), httpsAgent:new HttpsAgent({keepAlive:true,lookup:guardedLookup}) });
}
