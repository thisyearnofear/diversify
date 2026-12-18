// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../ElysiumLiquidityGate.sol";

contract MockEL1ReadHealth {
    uint8 public statusCode;
    uint8 public reason;
    uint64 public since;
    uint64 public coreHeight;
    uint64 public coreTimeMs;
    uint64 public blocksSincePin;
    uint64 public coreAgeMs;
    uint64 public epoch;

    constructor(
        uint8 statusCode_,
        uint8 reason_,
        uint64 since_,
        uint64 coreHeight_,
        uint64 coreTimeMs_,
        uint64 blocksSincePin_,
        uint64 coreAgeMs_,
        uint64 epoch_
    ) {
        statusCode = statusCode_;
        reason = reason_;
        since = since_;
        coreHeight = coreHeight_;
        coreTimeMs = coreTimeMs_;
        blocksSincePin = blocksSincePin_;
        coreAgeMs = coreAgeMs_;
        epoch = epoch_;
    }

    function status() external view returns (uint8, uint8, uint64, uint64, uint64, uint64, uint64, uint64) {
        return (statusCode, reason, since, coreHeight, coreTimeMs, blocksSincePin, coreAgeMs, epoch);
    }

    function readCost(address, uint64, uint64) external pure returns (uint64, uint64) {
        return (100_000, 0);
    }
}

contract MockDataRead {
    error WrongInput(uint256 actual, uint256 expected);

    uint256 public first;
    uint256 public second;
    bool public pair;
    uint256 public expectedInput;

    constructor(uint256 first_, uint256 second_, bool pair_, uint256 expectedInput_) {
        first = first_;
        second = second_;
        pair = pair_;
        expectedInput = expectedInput_;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        uint256 actual = input.length == 32 ? abi.decode(input, (uint256)) : type(uint256).max;
        if (actual != expectedInput) revert WrongInput(actual, expectedInput);
        return pair ? abi.encode(first, second) : abi.encode(first);
    }
}

contract ElysiumLiquidityGateTest is Test {
    address internal constant HEALTH = address(0xE15);
    address internal constant MARK = address(0x806);
    address internal constant ORACLE = address(0x807);
    address internal constant BBO = address(0x80E);

    ElysiumLiquidityGate public gate;

    address public owner = makeAddr("owner");
    uint256 public agentKey = 0xA11CE;
    address public agent;
    address public stranger = makeAddr("stranger");

    uint32 public asset = 3;
    uint64 public expiresAt;
    uint64 public deadline;
    bytes32 public evidenceHash = keccak256("coingecko evidence");
    uint64 public evidenceObservedAt;
    uint64 public evidenceExpiresAt;

    function setUp() public {
        vm.warp(1_800_000_000);
        agent = vm.addr(agentKey);
        evidenceObservedAt = uint64(block.timestamp);
        evidenceExpiresAt = uint64(block.timestamp + 15 minutes);
        installHealthySnapshot();
        installMarketReads(1_000_000, 1_000_000, 999_000, 1_001_000, asset);
        gate = new ElysiumLiquidityGate();
        expiresAt = uint64(block.timestamp + 1 hours);
        deadline = uint64(block.timestamp + 30 minutes);
    }

    function installHealthySnapshot() internal {
        installHealth(0, 0, 0, 818_000_000, uint64(block.timestamp * 1000), 0, 100, 0);
    }

    function installHealth(
        uint8 statusCode,
        uint8 reason,
        uint64 since,
        uint64 coreHeight,
        uint64 coreTimeMs,
        uint64 blocksSincePin,
        uint64 coreAgeMs,
        uint64 epoch
    ) internal {
        MockEL1ReadHealth mock = new MockEL1ReadHealth(
            statusCode, reason, since, coreHeight, coreTimeMs, blocksSincePin, coreAgeMs, epoch
        );
        vm.etch(HEALTH, address(mock).code);
        vm.copyStorage(address(mock), HEALTH);
    }

    function installMarketReads(uint64 mark, uint64 oracle, uint64 bid, uint64 ask, uint32 perp) internal {
        installData(MARK, mark, 0, false, perp);
        installData(ORACLE, oracle, 0, false, perp);
        installData(BBO, bid, ask, true, perp < 10_000 ? perp : 100_000 + perp);
    }

    function installData(address target, uint256 first, uint256 second, bool pair, uint256 expectedInput) internal {
        MockDataRead mock = new MockDataRead(first, second, pair, expectedInput);
        vm.etch(target, address(mock).code);
        vm.copyStorage(address(mock), target);
    }

    function createDefaultMandate() internal returns (uint256) {
        vm.prank(owner);
        return gate.createMandate(agent, asset, 1_000e6, 10e6, expiresAt, 50, 100);
    }

    function evidenceSignature(uint256 mandateId, uint256 externalCap) internal view returns (bytes memory) {
        return evidenceSignatureFor(mandateId, externalCap, evidenceHash, evidenceObservedAt, evidenceExpiresAt);
    }

    function evidenceSignatureFor(
        uint256 mandateId,
        uint256 externalCap,
        bytes32 evidenceHash_,
        uint64 observedAt,
        uint64 expiresAt_
    ) internal view returns (bytes memory) {
        bytes32 digest = gate.hashEvidence(mandateId, externalCap, evidenceHash_, observedAt, expiresAt_);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(agentKey, digest);
        return abi.encodePacked(r, s, v);
    }

    function evaluate(uint256 mandateId, uint256 externalCap) internal returns (ElysiumLiquidityGate.Decision memory) {
        vm.startPrank(agent);
        ElysiumLiquidityGate.Decision memory decision = gate.evaluateMandate(
            mandateId,
            externalCap,
            evidenceHash,
            evidenceObservedAt,
            evidenceExpiresAt,
            evidenceSignature(mandateId, externalCap),
            0,
            1_000,
            deadline
        );
        vm.stopPrank();
        return decision;
    }

    function testApprovedDecisionIsClampedByExternalEvidence() public {
        uint256 mandateId = createDefaultMandate();
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 500e6);

        assertTrue(decision.approved);
        assertEq(decision.approvedNotional, 500e6);
        assertEq(decision.spreadBps, 20);
        assertEq(decision.priceDeviationBps, 0);
        assertEq(gate.decisionCount(), 1);
        assertEq(gate.lastDecisionHash(mandateId), decision.decisionHash);
    }

    function testMandateCapBoundsExternalEvidence() public {
        uint256 mandateId = createDefaultMandate();
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 2_000e6);

        assertTrue(decision.approved);
        assertEq(decision.approvedNotional, 1_000e6);
    }

    function testThinExternalEvidenceRefusesWithoutReverting() public {
        uint256 mandateId = createDefaultMandate();
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 9e6);

        assertFalse(decision.approved);
        assertEq(decision.approvedNotional, 0);
        assertEq(gate.decisionCount(), 1);
    }

    function testWideSpreadRefuses() public {
        installMarketReads(1_000_000, 1_000_000, 990_000, 1_010_000, asset);
        uint256 mandateId = createDefaultMandate();
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 500e6);

        assertFalse(decision.approved);
        assertEq(decision.approvedNotional, 0);
        assertGt(decision.spreadBps, 50);
    }

    function testMarkOracleDeviationRefuses() public {
        installMarketReads(1_020_000, 1_000_000, 999_000, 1_001_000, asset);
        uint256 mandateId = createDefaultMandate();
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 500e6);

        assertFalse(decision.approved);
        assertEq(decision.priceDeviationBps, 200);
    }

    function testBuilderPerpUsesUnifiedAssetIdForBbo() public {
        uint32 builderPerp = 10_001;
        installMarketReads(1_000_000, 1_000_000, 999_000, 1_001_000, builderPerp);

        vm.prank(owner);
        uint256 mandateId = gate.createMandate(agent, builderPerp, 1_000e6, 10e6, expiresAt, 50, 100);
        ElysiumLiquidityGate.Decision memory decision = evaluate(mandateId, 500e6);

        assertTrue(decision.approved);
    }

    function testStaleSnapshotReverts() public {
        installHealth(0, 0, 0, 818_000_000, uint64(block.timestamp * 1000), 0, 3_000, 0);
        uint256 mandateId = createDefaultMandate();

        bytes memory sig = evidenceSignature(mandateId, 500e6);

        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(ElysiumLiquidityGate.SnapshotNotLive.selector, 0, 0, 3_000));
        gate.evaluateMandate(
            mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt, sig, 0, 1_000, deadline
        );
    }

    function testEpochMismatchReverts() public {
        uint256 mandateId = createDefaultMandate();

        bytes memory sig = evidenceSignature(mandateId, 500e6);

        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(ElysiumLiquidityGate.SnapshotEpochMismatch.selector, 9, 0));
        gate.evaluateMandate(
            mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt, sig, 9, 1_000, deadline
        );
    }

    function testStrangerCannotEvaluate() public {
        uint256 mandateId = createDefaultMandate();

        bytes memory sig = evidenceSignature(mandateId, 500e6);

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(ElysiumLiquidityGate.UnauthorizedCaller.selector, stranger));
        gate.evaluateMandate(
            mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt, sig, 0, 1_000, deadline
        );
    }

    function testInactiveMandateReverts() public {
        uint256 mandateId = createDefaultMandate();

        vm.prank(owner);
        gate.deactivateMandate(mandateId);

        bytes memory sig = evidenceSignature(mandateId, 500e6);

        vm.startPrank(agent);
        vm.expectRevert(ElysiumLiquidityGate.InvalidMandate.selector);
        gate.evaluateMandate(
            mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt, sig, 0, 1_000, deadline
        );
    }

    function testWrongEvidenceSignerReverts() public {
        uint256 mandateId = createDefaultMandate();
        bytes32 digest = gate.hashEvidence(mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt);
        uint256 wrongKey = 0xBADD;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(wrongKey, digest);

        vm.startPrank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(ElysiumLiquidityGate.InvalidEvidenceSignature.selector, vm.addr(wrongKey), agent)
        );
        gate.evaluateMandate(
            mandateId,
            500e6,
            evidenceHash,
            evidenceObservedAt,
            evidenceExpiresAt,
            abi.encodePacked(r, s, v),
            0,
            1_000,
            deadline
        );
    }

    function testExpiredEvidenceReverts() public {
        uint256 mandateId = createDefaultMandate();
        uint64 expiredAt = uint64(block.timestamp - 1);

        bytes memory sig = evidenceSignatureFor(mandateId, 500e6, evidenceHash, evidenceObservedAt, expiredAt);

        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(ElysiumLiquidityGate.EvidenceExpired.selector, expiredAt));
        gate.evaluateMandate(mandateId, 500e6, evidenceHash, evidenceObservedAt, expiredAt, sig, 0, 1_000, deadline);
    }

    function testZeroEvidenceHashReverts() public {
        uint256 mandateId = createDefaultMandate();

        bytes memory sig = evidenceSignatureFor(mandateId, 500e6, bytes32(0), evidenceObservedAt, evidenceExpiresAt);

        vm.startPrank(agent);
        vm.expectRevert(ElysiumLiquidityGate.EmptyEvidenceHash.selector);
        gate.evaluateMandate(
            mandateId, 500e6, bytes32(0), evidenceObservedAt, evidenceExpiresAt, sig, 0, 1_000, deadline
        );
    }

    function testExpiredMandateReverts() public {
        uint256 mandateId = createDefaultMandate();
        vm.warp(expiresAt + 1);

        bytes memory sig = evidenceSignature(mandateId, 500e6);

        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(ElysiumLiquidityGate.MandateExpired.selector, expiresAt));
        gate.evaluateMandate(
            mandateId, 500e6, evidenceHash, evidenceObservedAt, evidenceExpiresAt, sig, 0, 1_000, deadline + 2 hours
        );
    }

    function testInvalidMandateParametersRevert() public {
        vm.prank(owner);
        vm.expectRevert(ElysiumLiquidityGate.InvalidMandate.selector);
        gate.createMandate(address(0), asset, 1_000e6, 10e6, expiresAt, 50, 100);

        vm.prank(owner);
        vm.expectRevert(ElysiumLiquidityGate.InvalidMandate.selector);
        gate.createMandate(agent, 99_900_000, 1_000e6, 10e6, expiresAt, 50, 100);
    }
}
