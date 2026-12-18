import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, hexToBytes, type Hex } from 'viem';
import {
  accessListIntrinsicGas,
  EL1READ_BBO,
  EL1READ_CHUNK_ADDRESS,
  EL1READ_L2_BOOK,
  EL1READ_MARK_PX,
  elysiumLiquidityGateReads,
  encodeDeclaredEl1Reads,
} from '../el1read-access-list';

function bytes(hex: Hex): number[] {
  return [...hexToBytes(hex)];
}

describe('encodeDeclaredEl1Reads', () => {
  it('uses the target precompile tuple for a 32-byte input', () => {
    const input = encodeAbiParameters([{ type: 'uint32' }], [159]);
    const accessList = encodeDeclaredEl1Reads([{ address: EL1READ_MARK_PX, input }]);

    expect(accessList).toEqual([{ address: EL1READ_MARK_PX, storageKeys: [input] }]);
    expect(accessListIntrinsicGas(accessList)).toBe(4_300n);
  });

  it('chunks a 96-byte l2Book input into the documented 27+30 byte format', () => {
    const input = encodeAbiParameters(
      [{ type: 'uint32' }, { type: 'uint8' }, { type: 'uint64' }],
      [159, 1, 0n],
    );
    const raw = bytes(input);
    const accessList = encodeDeclaredEl1Reads([{ address: EL1READ_L2_BOOK, input }]);

    expect(accessList).toHaveLength(1);
    expect(accessList[0].address).toBe(EL1READ_CHUNK_ADDRESS);
    expect(accessList[0].storageKeys).toHaveLength(4);

    const [first, second, third, fourth] = accessList[0].storageKeys.map(bytes);
    expect(first.slice(0, 5)).toEqual([0, 0, 0xf0, 0, 96]);
    expect(first.slice(5, 32)).toEqual(raw.slice(0, 27));
    expect(second.slice(0, 2)).toEqual([0, 1]);
    expect(second.slice(2, 32)).toEqual(raw.slice(27, 57));
    expect(third.slice(0, 2)).toEqual([0, 2]);
    expect(third.slice(2, 32)).toEqual(raw.slice(57, 87));
    expect(fourth.slice(0, 2)).toEqual([0, 3]);
    expect(fourth.slice(2, 11)).toEqual(raw.slice(87, 96));
    expect(fourth.slice(11)).toEqual(new Array(21).fill(0));
  });

  it('numbers multiple chunked reads independently and deduplicates exact pairs', () => {
    const page0 = encodeAbiParameters(
      [{ type: 'uint32' }, { type: 'uint8' }, { type: 'uint64' }],
      [159, 1, 0n],
    );
    const page1 = encodeAbiParameters(
      [{ type: 'uint32' }, { type: 'uint8' }, { type: 'uint64' }],
      [159, 1, 1n],
    );
    const accessList = encodeDeclaredEl1Reads([
      { address: EL1READ_L2_BOOK, input: page1 },
      { address: EL1READ_L2_BOOK, input: page0 },
      { address: EL1READ_L2_BOOK, input: page0 },
    ]);
    const keys = accessList[0].storageKeys.map(bytes);

    expect(keys).toHaveLength(8);
    expect(keys[0][0]).toBe(0);
    expect(keys[4][0]).toBe(1);
    expect(accessList[0].address).toBe(EL1READ_CHUNK_ADDRESS);
  });

  it('builds the full bounded read declaration set for the liquidity gate', () => {
    const reads = elysiumLiquidityGateReads(159, 'buy');
    const accessList = encodeDeclaredEl1Reads(reads);
    const slots = accessList.reduce((total, entry) => total + entry.storageKeys.length, 0);

    expect(reads).toHaveLength(11);
    expect(slots).toBe(32);
    expect(accessListIntrinsicGas(accessList)).toBe(72_800n);
    expect(accessList.some((entry) => entry.address === EL1READ_BBO)).toBe(true);
  });

  it('matches the documented account-read intrinsic gas example', () => {
    const user = '0x0000000000000000000000000000000000000001';
    const spotBalance = encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint64' }],
      [user, 0n],
    );
    const position = encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint32' }],
      [user, 0],
    );
    const accessList = encodeDeclaredEl1Reads([
      { address: '0x0000000000000000000000000000000000000801', input: spotBalance },
      { address: '0x0000000000000000000000000000000000000813', input: position },
    ]);

    expect(accessList).toHaveLength(1);
    expect(accessList[0].address).toBe(EL1READ_CHUNK_ADDRESS);
    expect(accessList[0].storageKeys).toHaveLength(6);
    expect(accessListIntrinsicGas(accessList)).toBe(13_800n);
  });

  it('rejects inputs above the precompile size limit', () => {
    expect(() => encodeDeclaredEl1Reads([{ address: EL1READ_MARK_PX, input: `0x${'00'.repeat(1025)}` as Hex }]))
      .toThrow('1024');
  });
});
