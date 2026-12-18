// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

interface IEL1ReadHealth {
    function status()
        external
        view
        returns (
            uint8 statusCode,
            uint8 reason,
            uint64 since,
            uint64 coreHeight,
            uint64 coreTimeMs,
            uint64 blocksSincePin,
            uint64 coreAgeMs,
            uint64 epoch
        );

    function readCost(address target, uint64 inputLen, uint64 outputLen)
        external
        view
        returns (uint64 gasCost, uint64 calldataGas);
}

/**
 * @title ElysiumLiquidityGate
 * @notice Non-custodial mandate gate that evaluates bounded external liquidity evidence
 *         against live HyperCore prices and top-of-book spread through EL1Read.
 *
 * This is an initial spike: it enforces freshness, mark/oracle divergence and
 * best-bid/offer spread. It does not yet claim full book-depth enforcement; the
 * exact depth/slippage extension interface must be verified before that is added.
 * Notional values use quote-token units (USDC-style 1e6) chosen by the caller.
 */
contract ElysiumLiquidityGate is EIP712 {
    constructor() EIP712("DiversiFi Elysium Liquidity Gate", "1") {}

    IEL1ReadHealth internal constant EL1 = IEL1ReadHealth(address(0xE15));

    address internal constant MARK_PX = address(0x806);
    address internal constant ORACLE_PX = address(0x807);
    address internal constant BBO = address(0x80E);

    uint64 public constant DEFAULT_MAX_CORE_AGE_MS = 2_000;
    uint64 public constant RECOVERY_GRACE_SECONDS = 60;
    uint16 public constant BPS_DENOMINATOR = 10_000;
    bytes32 public constant EVIDENCE_TYPEHASH = keccak256(
        "LiquidityEvidence(uint256 mandateId,uint256 externalCapNotional,bytes32 evidenceHash,uint64 observedAt,uint64 expiresAt)"
    );

    struct Mandate {
        address owner;
        address evidenceSigner;
        uint32 asset;
        uint256 maxNotional;
        uint256 minNotional;
        uint64 expiresAt;
        uint16 maxSpreadBps;
        uint16 maxPriceDeviationBps;
        bool active;
    }

    struct Decision {
        bool approved;
        uint256 approvedNotional;
        uint256 externalCapNotional;
        bytes32 evidenceHash;
        uint64 evidenceObservedAt;
        uint64 evidenceExpiresAt;
        bytes32 decisionHash;
        uint64 coreHeight;
        uint64 coreTimeMs;
        uint64 epoch;
        uint64 mark;
        uint64 oracle;
        uint64 bid;
        uint64 ask;
        uint256 spreadBps;
        uint256 priceDeviationBps;
    }

    uint256 public mandateCount;
    uint256 public decisionCount;
    mapping(uint256 => Mandate) public mandates;
    mapping(uint256 => bytes32) public lastDecisionHash;

    event MandateCreated(
        uint256 indexed mandateId,
        address indexed owner,
        address indexed evidenceSigner,
        uint32 asset,
        uint256 maxNotional,
        uint256 minNotional,
        uint64 expiresAt,
        uint16 maxSpreadBps,
        uint16 maxPriceDeviationBps
    );

    event MandateDeactivated(uint256 indexed mandateId, address indexed owner);

    event DecisionCommitted(
        uint256 indexed decisionId,
        uint256 indexed mandateId,
        address indexed caller,
        bool approved,
        uint256 approvedNotional,
        uint256 externalCapNotional,
        bytes32 evidenceHash,
        uint64 evidenceObservedAt,
        uint64 evidenceExpiresAt,
        bytes32 decisionHash,
        uint64 coreHeight,
        uint64 coreTimeMs,
        uint64 epoch,
        uint64 mark,
        uint64 oracle,
        uint64 bid,
        uint64 ask,
        uint256 spreadBps,
        uint256 priceDeviationBps
    );

    error InvalidMandate();
    error InvalidMandateId(uint256 mandateId);
    error UnauthorizedCaller(address caller);
    error MandateExpired(uint64 expiresAt);
    error DeadlinePassed(uint64 deadline);
    error EmptyEvidenceHash();
    error InvalidEvidence();
    error EvidenceExpired(uint64 expiresAt);
    error EvidenceFromFuture(uint64 observedAt);
    error InvalidEvidenceSignature(address recovered, address expected);
    error SnapshotNotLive(uint8 statusCode, uint8 reason, uint64 coreAgeMs);
    error SnapshotEpochMismatch(uint64 expectedEpoch, uint64 actualEpoch);
    error SnapshotRecovering(uint64 since);
    error ReadUnavailable(address target);

    function createMandate(
        address evidenceSigner,
        uint32 asset,
        uint256 maxNotional,
        uint256 minNotional,
        uint64 expiresAt,
        uint16 maxSpreadBps,
        uint16 maxPriceDeviationBps
    ) external returns (uint256 mandateId) {
        if (
            evidenceSigner == address(0) || maxNotional == 0 || minNotional > maxNotional || asset >= 99_900_000
                || expiresAt <= block.timestamp || maxSpreadBps > BPS_DENOMINATOR
                || maxPriceDeviationBps > BPS_DENOMINATOR
        ) {
            revert InvalidMandate();
        }

        mandateId = ++mandateCount;
        mandates[mandateId] = Mandate({
            owner: msg.sender,
            evidenceSigner: evidenceSigner,
            asset: asset,
            maxNotional: maxNotional,
            minNotional: minNotional,
            expiresAt: expiresAt,
            maxSpreadBps: maxSpreadBps,
            maxPriceDeviationBps: maxPriceDeviationBps,
            active: true
        });

        emit MandateCreated(
            mandateId,
            msg.sender,
            evidenceSigner,
            asset,
            maxNotional,
            minNotional,
            expiresAt,
            maxSpreadBps,
            maxPriceDeviationBps
        );
    }

    function deactivateMandate(uint256 mandateId) external {
        Mandate storage mandate = _mandate(mandateId);
        if (msg.sender != mandate.owner) revert UnauthorizedCaller(msg.sender);
        mandate.active = false;
        emit MandateDeactivated(mandateId, msg.sender);
    }

    function evaluateMandate(
        uint256 mandateId,
        uint256 externalCapNotional,
        bytes32 evidenceHash,
        uint64 evidenceObservedAt,
        uint64 evidenceExpiresAt,
        bytes calldata evidenceSignature,
        uint64 expectedEpoch,
        uint64 maxCoreAgeMs,
        uint64 deadline
    ) external returns (Decision memory decision) {
        Mandate storage mandate = _mandate(mandateId);
        if (msg.sender != mandate.owner && msg.sender != mandate.evidenceSigner) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (!mandate.active) revert InvalidMandate();
        if (block.timestamp > mandate.expiresAt) revert MandateExpired(mandate.expiresAt);
        if (block.timestamp > deadline) revert DeadlinePassed(deadline);
        if (evidenceHash == bytes32(0)) revert EmptyEvidenceHash();
        if (evidenceExpiresAt <= block.timestamp) revert EvidenceExpired(evidenceExpiresAt);
        if (evidenceObservedAt > block.timestamp) revert EvidenceFromFuture(evidenceObservedAt);
        if (evidenceExpiresAt < evidenceObservedAt) revert InvalidEvidence();
        address recoveredEvidenceSigner = ECDSA.recover(
            hashEvidence(mandateId, externalCapNotional, evidenceHash, evidenceObservedAt, evidenceExpiresAt),
            evidenceSignature
        );
        if (recoveredEvidenceSigner != mandate.evidenceSigner) {
            revert InvalidEvidenceSignature(recoveredEvidenceSigner, mandate.evidenceSigner);
        }

        (
            uint8 statusCode,
            uint8 reason,
            uint64 since,
            uint64 coreHeight,
            uint64 coreTimeMs,,
            uint64 coreAgeMs,
            uint64 epoch
        ) = EL1.status();

        if (epoch != expectedEpoch) revert SnapshotEpochMismatch(expectedEpoch, epoch);
        uint64 ageLimit = maxCoreAgeMs == 0 ? DEFAULT_MAX_CORE_AGE_MS : maxCoreAgeMs;
        if (coreHeight == 0 || statusCode != 0 || reason != 0 || coreAgeMs > ageLimit) {
            revert SnapshotNotLive(statusCode, reason, coreAgeMs);
        }
        if (since != 0 && block.timestamp < uint256(since) + RECOVERY_GRACE_SECONDS) {
            revert SnapshotRecovering(since);
        }

        uint64 mark = _readUint64(MARK_PX, abi.encode(mandate.asset));
        uint64 oracle = _readUint64(ORACLE_PX, abi.encode(mandate.asset));
        (uint64 bid, uint64 ask) = _readBbo(mandate.asset);

        uint256 spreadBps = 0;
        uint256 deviationBps = 0;
        bool coreMarketHealthy = mark != 0 && oracle != 0 && bid != 0 && ask != 0 && ask >= bid;

        if (coreMarketHealthy) {
            uint256 mid = (uint256(bid) + uint256(ask)) / 2;
            spreadBps = ((uint256(ask) - uint256(bid)) * BPS_DENOMINATOR) / mid;
            uint256 priceDiff = mark > oracle ? uint256(mark) - uint256(oracle) : uint256(oracle) - uint256(mark);
            deviationBps = (priceDiff * BPS_DENOMINATOR) / uint256(oracle);
        }

        bool withinCoreBounds =
            coreMarketHealthy && spreadBps <= mandate.maxSpreadBps && deviationBps <= mandate.maxPriceDeviationBps;
        uint256 cappedNotional = externalCapNotional < mandate.maxNotional ? externalCapNotional : mandate.maxNotional;
        bool approved = withinCoreBounds && cappedNotional >= mandate.minNotional && cappedNotional != 0;
        uint256 approvedNotional = approved ? cappedNotional : 0;

        bytes32 decisionHash = keccak256(
            abi.encode(
                mandateId,
                externalCapNotional,
                evidenceHash,
                evidenceObservedAt,
                evidenceExpiresAt,
                approved,
                approvedNotional,
                coreHeight,
                coreTimeMs,
                epoch,
                mark,
                oracle,
                bid,
                ask,
                spreadBps,
                deviationBps,
                block.timestamp
            )
        );

        uint256 decisionId = ++decisionCount;
        lastDecisionHash[mandateId] = decisionHash;

        decision = Decision({
            approved: approved,
            approvedNotional: approvedNotional,
            externalCapNotional: externalCapNotional,
            evidenceHash: evidenceHash,
            evidenceObservedAt: evidenceObservedAt,
            evidenceExpiresAt: evidenceExpiresAt,
            decisionHash: decisionHash,
            coreHeight: coreHeight,
            coreTimeMs: coreTimeMs,
            epoch: epoch,
            mark: mark,
            oracle: oracle,
            bid: bid,
            ask: ask,
            spreadBps: spreadBps,
            priceDeviationBps: deviationBps
        });

        emit DecisionCommitted(
            decisionId,
            mandateId,
            msg.sender,
            approved,
            approvedNotional,
            externalCapNotional,
            evidenceHash,
            evidenceObservedAt,
            evidenceExpiresAt,
            decisionHash,
            coreHeight,
            coreTimeMs,
            epoch,
            mark,
            oracle,
            bid,
            ask,
            spreadBps,
            deviationBps
        );
    }

    function hashEvidence(
        uint256 mandateId,
        uint256 externalCapNotional,
        bytes32 evidenceHash,
        uint64 evidenceObservedAt,
        uint64 evidenceExpiresAt
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    EVIDENCE_TYPEHASH,
                    mandateId,
                    externalCapNotional,
                    evidenceHash,
                    evidenceObservedAt,
                    evidenceExpiresAt
                )
            )
        );
    }

    function _mandate(uint256 mandateId) internal view returns (Mandate storage) {
        if (mandateId == 0 || mandateId > mandateCount) revert InvalidMandateId(mandateId);
        return mandates[mandateId];
    }

    function _readUint64(address target, bytes memory input) internal view returns (uint64) {
        bytes memory output = _rawRead(target, input, 32);
        return abi.decode(output, (uint64));
    }

    function _unifiedPerpAsset(uint32 perp) internal pure returns (uint32) {
        return perp < 10_000 ? perp : 100_000 + perp;
    }

    function _readBbo(uint32 asset) internal view returns (uint64 bid, uint64 ask) {
        bytes memory output = _rawRead(BBO, abi.encode(_unifiedPerpAsset(asset)), 64);
        return abi.decode(output, (uint64, uint64));
    }

    function _rawRead(address target, bytes memory input, uint64 maxOutput) internal view returns (bytes memory) {
        (uint64 cap,) = EL1.readCost(target, uint64(input.length), maxOutput);
        (bool ok, bytes memory output) = target.staticcall{gas: cap}(input);
        if (!ok || output.length != maxOutput) revert ReadUnavailable(target);
        return output;
    }
}
