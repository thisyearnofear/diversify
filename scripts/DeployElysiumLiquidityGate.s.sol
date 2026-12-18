// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../contracts/ElysiumLiquidityGate.sol";

/**
 * @notice Deploy the Elysium liquidity-gate spike.
 *
 * Usage:
 *   source .env.local
 *   forge script scripts/DeployElysiumLiquidityGate.s.sol \
 *     --rpc-url elysium_testnet \
 *     --broadcast
 *
 * Deployment itself does not depend on EL1Read market data. Evaluation
 * transactions do, and must carry the required read declarations.
 */
contract DeployElysiumLiquidityGate is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        ElysiumLiquidityGate gate = new ElysiumLiquidityGate();

        vm.stopBroadcast();

        console.log("ElysiumLiquidityGate deployed to:", address(gate));
        console.log("Deployer:", vm.addr(deployerKey));
    }
}
