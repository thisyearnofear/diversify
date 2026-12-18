import { bytesToHex, encodeAbiParameters, hexToBytes, type AccessList, type Address, type Hex } from 'viem';

export const EL1READ_CHUNK_ADDRESS = '0x0000000000000000000000000000000000000e16' as Address;
export const EL1READ_MARK_PX = '0x0000000000000000000000000000000000000806' as Address;
export const EL1READ_ORACLE_PX = '0x0000000000000000000000000000000000000807' as Address;
export const EL1READ_BBO = '0x000000000000000000000000000000000000080e' as Address;
export const EL1READ_L2_BOOK = '0x00000000000000000000000000000000000008f0' as Address;
export const EL1READ_L2_BOOK_INFO = '0x00000000000000000000000000000000000008f1' as Address;
export const EL1READ_MAX_DECLARED_READS = 32;
export const EL1READ_MAX_ACCESS_LIST_SLOTS = 256;
export const EL1READ_MAX_INPUT_BYTES = 1_024;
export const ELYSIUM_L2_BOOK_PAGE_SIZE = 20;
export const ELYSIUM_MAX_L2_BOOK_PAGES = 7;

export interface DeclaredEl1Read {
  address: Address;
  input: Hex;
}

function assertHexInput(input: Hex): void {
  if (!/^0x(?:[0-9a-fA-F]{2})*$/.test(input)) throw new Error('EL1Read input must be even-length hex');
}

function hexBytes(input: Hex): Uint8Array {
  assertHexInput(input);
  return hexToBytes(input);
}

function compareHex(left: Hex, right: Hex): number {
  const a = left.slice(2).toLowerCase();
  const b = right.slice(2).toLowerCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

function chunkKey(bytes: Iterable<number>): Hex {
  const out = new Uint8Array(32);
  let index = 0;
  for (const byte of bytes) {
    if (index >= 32) throw new Error('EL1Read access-list chunk overflow');
    out[index] = byte;
    index += 1;
  }
  return bytesToHex(out);
}

function* firstChunkBytes(readId: number, address: Address, input: Uint8Array): Generator<number> {
  yield readId;
  yield 0;
  yield Number(BigInt(address) & 0xffn);
  yield (input.length >> 8) & 0xff;
  yield input.length & 0xff;
  for (const byte of input.slice(0, 27)) yield byte;
}

function* continuationChunkBytes(readId: number, index: number, input: Uint8Array, offset: number): Generator<number> {
  yield readId;
  yield index;
  for (const byte of input.slice(offset, offset + 30)) yield byte;
}

function declaredReadKey(read: DeclaredEl1Read): string {
  return `${read.address.toLowerCase()}:${read.input.toLowerCase()}`;
}

export function encodeDeclaredEl1Reads(reads: readonly DeclaredEl1Read[]): AccessList {
  const unique = new Map<string, DeclaredEl1Read>();
  for (const read of reads) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(read.address)) throw new Error(`Invalid EL1Read address ${read.address}`);
    const input = hexBytes(read.input);
    if (input.length > EL1READ_MAX_INPUT_BYTES) throw new Error('EL1Read input exceeds 1024 bytes');
    unique.set(declaredReadKey(read), { address: read.address.toLowerCase() as Address, input: read.input.toLowerCase() as Hex });
  }
  if (unique.size > EL1READ_MAX_DECLARED_READS) throw new Error('Too many distinct EL1Read declarations');

  const sorted = [...unique.values()].sort((left, right) => {
    const byAddress = left.address.toLowerCase().localeCompare(right.address.toLowerCase());
    return byAddress !== 0 ? byAddress : compareHex(left.input, right.input);
  });

  const keysByAddress = new Map<string, Hex[]>();
  let readId = 0;
  for (const read of sorted) {
    const input = hexBytes(read.input);
    if (input.length === 32) {
      const tupleAddress = read.address.toLowerCase();
      const keys = keysByAddress.get(tupleAddress) ?? [];
      if (!keys.includes(read.input.toLowerCase() as Hex)) keys.push(read.input.toLowerCase() as Hex);
      keysByAddress.set(tupleAddress, keys);
      continue;
    }

    if (readId > 255) throw new Error('Too many chunked EL1Read declarations');
    const chunks: Hex[] = [chunkKey(firstChunkBytes(readId, read.address, input))];
    for (let offset = 27, index = 1; offset < input.length; offset += 30, index += 1) {
      chunks.push(chunkKey(continuationChunkBytes(readId, index, input, offset)));
    }
    readId += 1;

    const tupleAddress = EL1READ_CHUNK_ADDRESS.toLowerCase();
    const keys = keysByAddress.get(tupleAddress) ?? [];
    for (const key of chunks) if (!keys.includes(key)) keys.push(key);
    keysByAddress.set(tupleAddress, keys);
  }

  const accessList = [...keysByAddress.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([address, storageKeys]) => ({ address: address as Address, storageKeys }));
  const slots = accessList.reduce((total, entry) => total + entry.storageKeys.length, 0);
  if (slots > EL1READ_MAX_ACCESS_LIST_SLOTS) throw new Error('Too many EL1Read access-list slots');
  return accessList;
}

export function accessListIntrinsicGas(accessList: AccessList): bigint {
  return accessList.reduce(
    (total, entry) => total + 2_400n + BigInt(entry.storageKeys.length) * 1_900n,
    0n,
  );
}

export function unifiedPerpAsset(perp: number | bigint): bigint {
  const value = BigInt(perp);
  if (value < 0n || value >= 99_900_000n) throw new Error('Invalid perp asset index');
  return value < 10_000n ? value : 100_000n + value;
}

export function elysiumLiquidityGateReads(perp: number | bigint, side: 'buy' | 'sell', maxPages = ELYSIUM_MAX_L2_BOOK_PAGES): DeclaredEl1Read[] {
  if (!Number.isInteger(maxPages) || maxPages < 0 || maxPages > ELYSIUM_MAX_L2_BOOK_PAGES) throw new Error('Invalid l2Book page count');
  const unified = unifiedPerpAsset(perp);
  const fixedInput = encodeAbiParameters([{ type: 'uint32' }], [Number(perp)]);
  const unifiedInput = encodeAbiParameters([{ type: 'uint32' }], [Number(unified)]);
  const bookSide = side === 'buy' ? 1 : 0;
  const reads: DeclaredEl1Read[] = [
    { address: EL1READ_MARK_PX, input: fixedInput },
    { address: EL1READ_ORACLE_PX, input: fixedInput },
    { address: EL1READ_BBO, input: unifiedInput },
    { address: EL1READ_L2_BOOK_INFO, input: unifiedInput },
  ];
  for (let page = 0; page < maxPages; page += 1) {
    reads.push({
      address: EL1READ_L2_BOOK,
      input: encodeAbiParameters([{ type: 'uint32' }, { type: 'uint8' }, { type: 'uint64' }], [Number(unified), bookSide, BigInt(page)]),
    });
  }
  return reads;
}
