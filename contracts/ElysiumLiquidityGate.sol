// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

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
 *         against live HyperCore prices, top-of-book spread and full-book expected
 *         slippage through EL1Read.
 *
 * Notional values use quote-token units (USDC-style 1e6) chosen by the caller.
 * For a perpetual market, HyperCore's price/size scaling makes raw size times raw
 * price a quote-token 1e6 notional. The gate walks up to seven 20-level pages
 * (the eight-heavy-read transaction budget including book metadata) and clamps
 * the approved mid-marked notional to the amount executable inside the mandate's
 * average execution-slippage bound. Slippage is reported separately as the cost
 * or proceeds impact against that mid. The gate evaluates a decision and commits
 * evidence; it does not itself trade or custody user funds.
 */
contract ElysiumLiquidityGate is EIP712 {
    constructor() EIP712("DiversiFi Elysium Liquidity Gate", "1") {}

    IEL1ReadHealth internal constant EL1 = IEL1ReadHealth(address(0xE15));

    address internal constant MARK_PX = address(0x806);
    address internal constant ORACLE_PX = address(0x807);
    address internal constant BBO = address(0x80E);
    address internal constant L2_BOOK = address(0x8F0);
    address internal constant L2_BOOK_INFO = address(0x8F1);

    uint64 public constant DEFAULT_MAX_CORE_AGE_MS = 2_000;
    uint64 public constant RECOVERY_GRACE_SECONDS = 60;
    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint8 public constant SIDE_BUY = 0;
    uint8 public constant SIDE_SELL = 1;
    uint8 public constant BOOK_SIDE_BIDS = 0;
    uint8 public constant BOOK_SIDE_ASKS = 1;
    uint64 public constant BOOK_PAGE_SIZE = 20;
    uint64 public constant MAX_BOOK_PAGES = 7;
    uint64 public constant MAX_BOOK_PAGE_OUTPUT = 64 + 20 * 96;
    bytes32 public constant EVIDENCE_TYPEHASH = keccak256(
        "LiquidityEvidence(uint256 mandateId,uint256 externalCapNotional,bytes32 evidenceHash,uint64 observedAt,uint64 expiresAt)"
    );

    struct Mandate {
        address owner;
        address evidenceSigner;
        uint32 asset;
        uint8 side;
        uint256 maxNotional;
        uint256 minNotional;
        uint64 expiresAt;
        uint16 maxSpreadBps;
        uint16 maxPriceDeviationBps;
        uint16 maxSlippageBps;
        bool active;
    }

    struct Decision {
        bool approved;
        uint256 approvedNotional;
        uint256 externalCapNotional;
        uint256 depthCapNotional;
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
        uint256 expectedSlippageBps;
        uint64 bookLevelsRead;
        uint64 bookPagesRead;
        uint64 bookLevelsAvailable;
    }

    struct BookLevel {
        uint64 px;
        uint64 sz;
        uint64 n;
    }

    struct BookEvaluation {
        uint256 depthCapNotional;
        uint256 expectedSlippageBps;
        uint64 levelsRead;
        uint64 pagesRead;
        uint64 levelsAvailable;
        bool sufficientForCandidate;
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
        uint8 side,
        uint256 maxNotional,
        uint256 minNotional,
        uint64 expiresAt,
        uint16 maxSpreadBps,
        uint16 maxPriceDeviationBps,
        uint16 maxSlippageBps
    );

    event MandateDeactivated(uint256 indexed mandateId, address indexed owner);

    event DecisionCommitted(
        uint256 indexed decisionId,
        uint256 indexed mandateId,
        address indexed caller,
        bool approved,
        uint256 approvedNotional,
        uint256 externalCapNotional,
        uint256 depthCapNotional,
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
        uint256 priceDeviationBps,
        uint256 expectedSlippageBps,
        uint64 bookLevelsRead,
        uint64 bookPagesRead,
        uint64 bookLevelsAvailable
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
        uint8 side,
        uint256 maxNotional,
        uint256 minNotional,
        uint64 expiresAt,
        uint16 maxSpreadBps,
        uint16 maxPriceDeviationBps,
        uint16 maxSlippageBps
    ) external returns (uint256 mandateId) {
        if (
            evidenceSigner == address(0) || maxNotional == 0 || minNotional > maxNotional || asset >= 99_900_000
                || side > SIDE_SELL || expiresAt <= block.timestamp || maxSpreadBps > BPS_DENOMINATOR
                || maxPriceDeviationBps > BPS_DENOMINATOR || maxSlippageBps > BPS_DENOMINATOR
        ) {
            revert InvalidMandate();
        }

        mandateId = ++mandateCount;
        mandates[mandateId] = Mandate({
            owner: msg.sender,
            evidenceSigner: evidenceSigner,
            asset: asset,
            side: side,
            maxNotional: maxNotional,
            minNotional: minNotional,
            expiresAt: expiresAt,
            maxSpreadBps: maxSpreadBps,
            maxPriceDeviationBps: maxPriceDeviationBps,
            maxSlippageBps: maxSlippageBps,
            active: true
        });

        emit MandateCreated(
            mandateId,
            msg.sender,
            evidenceSigner,
            asset,
            side,
            maxNotional,
            minNotional,
            expiresAt,
            maxSpreadBps,
            maxPriceDeviationBps,
            maxSlippageBps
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
        uint256 mid = 0;
        BookEvaluation memory book;

        if (coreMarketHealthy) {
            mid = (uint256(bid) + uint256(ask)) / 2;
            spreadBps = ((uint256(ask) - uint256(bid)) * BPS_DENOMINATOR) / mid;
            uint256 priceDiff = mark > oracle ? uint256(mark) - uint256(oracle) : uint256(oracle) - uint256(mark);
            deviationBps = (priceDiff * BPS_DENOMINATOR) / uint256(oracle);
        }

        uint256 cappedNotional = externalCapNotional < mandate.maxNotional ? externalCapNotional : mandate.maxNotional;
        if (coreMarketHealthy && cappedNotional != 0) {
            book = _evaluateBook(mandate, uint64(mid), cappedNotional);
        }

        bool withinCoreBounds =
            coreMarketHealthy && spreadBps <= mandate.maxSpreadBps && deviationBps <= mandate.maxPriceDeviationBps;
        uint256 depthLimitedNotional = cappedNotional < book.depthCapNotional ? cappedNotional : book.depthCapNotional;
        bool approved = withinCoreBounds && depthLimitedNotional >= mandate.minNotional && depthLimitedNotional != 0;
        uint256 approvedNotional = approved ? depthLimitedNotional : 0;

        bytes32 decisionHash = keccak256(
            abi.encode(
                mandateId,
                externalCapNotional,
                evidenceHash,
                evidenceObservedAt,
                evidenceExpiresAt,
                approved,
                approvedNotional,
                book.depthCapNotional,
                coreHeight,
                coreTimeMs,
                epoch,
                mark,
                oracle,
                bid,
                ask,
                spreadBps,
                deviationBps,
                book.expectedSlippageBps,
                book.levelsRead,
                book.pagesRead,
                book.levelsAvailable,
                block.timestamp
            )
        );

        uint256 decisionId = ++decisionCount;
        lastDecisionHash[mandateId] = decisionHash;

        decision = Decision({
            approved: approved,
            approvedNotional: approvedNotional,
            externalCapNotional: externalCapNotional,
            depthCapNotional: book.depthCapNotional,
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
            priceDeviationBps: deviationBps,
            expectedSlippageBps: book.expectedSlippageBps,
            bookLevelsRead: book.levelsRead,
            bookPagesRead: book.pagesRead,
            bookLevelsAvailable: book.levelsAvailable
        });

        emit DecisionCommitted(
            decisionId,
            mandateId,
            msg.sender,
            approved,
            approvedNotional,
            externalCapNotional,
            book.depthCapNotional,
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
            deviationBps,
            book.expectedSlippageBps,
            book.levelsRead,
            book.pagesRead,
            book.levelsAvailable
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

    function _evaluateBook(Mandate storage mandate, uint64 mid, uint256 candidateNotional)
        internal
        view
        returns (BookEvaluation memory evaluation)
    {
        uint32 unifiedAsset = _unifiedPerpAsset(mandate.asset);
        uint8 bookSide = mandate.side == SIDE_BUY ? BOOK_SIDE_ASKS : BOOK_SIDE_BIDS;
        uint256 requiredSize = Math.mulDiv(candidateNotional, 1, uint256(mid), Math.Rounding.Ceil);

        bytes memory bookInfo = _rawRead(L2_BOOK_INFO, abi.encode(unifiedAsset), 128);
        (,, uint64 bids, uint64 asks) = abi.decode(bookInfo, (uint8, uint8, uint64, uint64));
        evaluation.levelsAvailable = bookSide == BOOK_SIDE_ASKS ? asks : bids;

        uint256 remainingSize = requiredSize;
        uint256 filledSize = 0;
        uint256 filledCost = 0;
        bool stopScan = false;

        for (
            uint64 page = 0;
            page < MAX_BOOK_PAGES && page * BOOK_PAGE_SIZE < evaluation.levelsAvailable && remainingSize != 0
                && !stopScan;
            ++page
        ) {
            bytes memory pageOutput = _rawRead(L2_BOOK, abi.encode(unifiedAsset, bookSide, page), MAX_BOOK_PAGE_OUTPUT);
            BookLevel[] memory levels = abi.decode(pageOutput, (BookLevel[]));
            evaluation.pagesRead++;
            if (levels.length == 0) break;

            for (uint256 i = 0; i < levels.length && remainingSize != 0; ++i) {
                BookLevel memory level = levels[i];
                evaluation.levelsRead++;
                if (level.px == 0 || level.sz == 0) {
                    stopScan = true;
                    break;
                }

                uint256 fillSize = level.sz < remainingSize ? uint256(level.sz) : remainingSize;
                uint256 candidateSize = filledSize + fillSize;
                uint256 candidateCost = filledCost + fillSize * uint256(level.px);

                if (_withinSlippage(mandate.side, candidateCost, candidateSize, mid, mandate.maxSlippageBps)) {
                    filledSize = candidateSize;
                    filledCost = candidateCost;
                    remainingSize -= fillSize;
                    continue;
                }

                uint256 partialSize = _partialFillWithinSlippage(
                    mandate.side, filledCost, filledSize, level.px, mid, mandate.maxSlippageBps
                );
                if (partialSize != 0) {
                    if (partialSize > fillSize) partialSize = fillSize;
                    filledSize += partialSize;
                    filledCost += partialSize * uint256(level.px);
                    remainingSize -= partialSize;
                }
                stopScan = true;
                break;
            }
        }

        evaluation.sufficientForCandidate = remainingSize == 0;
        evaluation.depthCapNotional = evaluation.sufficientForCandidate ? candidateNotional : filledSize * uint256(mid);
        evaluation.expectedSlippageBps =
            filledSize == 0 ? 0 : _averageSlippageBps(mandate.side, filledCost, filledSize, mid);
    }

    function _withinSlippage(uint8 side, uint256 cost, uint256 size, uint64 mid, uint16 maxSlippageBps)
        internal
        pure
        returns (bool)
    {
        if (size == 0) return true;
        if (side == SIDE_BUY) {
            return cost * BPS_DENOMINATOR <= uint256(mid) * size * (uint256(BPS_DENOMINATOR) + uint256(maxSlippageBps));
        }
        return cost * BPS_DENOMINATOR >= uint256(mid) * size * (uint256(BPS_DENOMINATOR) - uint256(maxSlippageBps));
    }

    function _partialFillWithinSlippage(
        uint8 side,
        uint256 currentCost,
        uint256 currentSize,
        uint64 levelPrice,
        uint64 mid,
        uint16 maxSlippageBps
    ) internal pure returns (uint256) {
        if (!_withinSlippage(side, currentCost, currentSize, mid, maxSlippageBps)) return 0;

        if (side == SIDE_BUY) {
            uint256 limit = uint256(mid) * (uint256(BPS_DENOMINATOR) + uint256(maxSlippageBps));
            uint256 price = uint256(levelPrice) * BPS_DENOMINATOR;
            if (price <= limit) return type(uint256).max;
            uint256 slack = limit * currentSize - currentCost * BPS_DENOMINATOR;
            return slack / (price - limit);
        }

        uint256 floorLimit = uint256(mid) * (uint256(BPS_DENOMINATOR) - uint256(maxSlippageBps));
        uint256 sellPrice = uint256(levelPrice) * BPS_DENOMINATOR;
        if (sellPrice >= floorLimit) return type(uint256).max;
        uint256 sellSlack = currentCost * BPS_DENOMINATOR - floorLimit * currentSize;
        return sellSlack / (floorLimit - sellPrice);
    }

    function _averageSlippageBps(uint8 side, uint256 cost, uint256 size, uint64 mid) internal pure returns (uint256) {
        uint256 averageRatioBps = Math.mulDiv(cost, BPS_DENOMINATOR, size * uint256(mid), Math.Rounding.Ceil);
        if (side == SIDE_BUY) {
            return averageRatioBps > BPS_DENOMINATOR ? averageRatioBps - BPS_DENOMINATOR : 0;
        }
        return averageRatioBps < BPS_DENOMINATOR ? BPS_DENOMINATOR - averageRatioBps : 0;
    }

    function _readUint64(address target, bytes memory input) internal view returns (uint64) {
        bytes memory output = _rawReadExact(target, input, 32);
        return abi.decode(output, (uint64));
    }

    function _unifiedPerpAsset(uint32 perp) internal pure returns (uint32) {
        return perp < 10_000 ? perp : 100_000 + perp;
    }

    function _readBbo(uint32 asset) internal view returns (uint64 bid, uint64 ask) {
        bytes memory output = _rawReadExact(BBO, abi.encode(_unifiedPerpAsset(asset)), 64);
        return abi.decode(output, (uint64, uint64));
    }

    function _rawReadExact(address target, bytes memory input, uint64 expectedOutput)
        internal
        view
        returns (bytes memory)
    {
        bytes memory output = _rawRead(target, input, expectedOutput);
        if (output.length != expectedOutput) revert ReadUnavailable(target);
        return output;
    }

    function _rawRead(address target, bytes memory input, uint64 maxOutput) internal view returns (bytes memory) {
        (uint64 cap,) = EL1.readCost(target, uint64(input.length), maxOutput);
        (bool ok, bytes memory output) = target.staticcall{gas: cap}(input);
        if (!ok || output.length == 0 || output.length > maxOutput) revert ReadUnavailable(target);
        return output;
    }
}
