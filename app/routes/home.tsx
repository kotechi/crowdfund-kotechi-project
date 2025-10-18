import { Card } from "~/components/card";
import type { Route } from "./+types/home";
import { TextRotate } from "~/components/text-rotate";
import { Donut, Target, Clock, TrendingUp, RefreshCw, Wallet, AlertCircle, CheckCircle, X, Info } from "lucide-react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { useWallet } from "~/hooks/use-wallet";
import { useNativeBalance } from "~/hooks/use-native-balance";
import { useSubmitTransaction } from "~/hooks/use-submit-transaction";
import * as Crowdfund from "../../packages/CA5B52KKRNGRP4ZTXBX3HH2CUO2PCIHEUE7C342OCVNWQEYO4QKJVOIY";
import { signTransaction } from "~/config/wallet.client";
import { useState, useMemo, useEffect } from "react";

type NotificationType = "success" | "error" | "warning" | "info";

interface Notification {
  id: string;
  type: NotificationType;
  message: string;
}

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Stellar Crowdfunding" },
    { name: "description", content: "Decentralized crowdfunding on Stellar" },
  ];
}

export default function Home() {
  const RPC_URL = "https://soroban-testnet.stellar.org:443";
  const { address, isConnected } = useWallet();
  const { balance, refetch: refetchBalance } = useNativeBalance(address);

  const [amount, setAmount] = useState<string>("");
  const [total, setTotal] = useState(0);
  const [previousTotal, setPreviousTotal] = useState(0);
  
  const [goal, setGoal] = useState(0);
  const [deadline, setDeadline] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [userDonation, setUserDonation] = useState(0);
  const [isGoalReached, setIsGoalReached] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [progressPercentage, setProgressPercentage] = useState(0);
  const [isRefunding, setIsRefunding] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const contract = useMemo(() => {
    if (!isConnected || address === "-") return null;

    return new Crowdfund.Client({
      ...Crowdfund.networks.testnet,
      rpcUrl: RPC_URL,
      signTransaction,
      publicKey: address,
    });
  }, [isConnected, address]);

  const { submit, isSubmitting } = useSubmitTransaction({
    rpcUrl: RPC_URL,
    networkPassphrase: Crowdfund.networks.testnet.networkPassphrase,
    onSuccess: handleOnSuccess,
    onError: handleOnError,
  });

  // Notification functions
  const addNotification = (type: NotificationType, message: string) => {
    const id = Date.now().toString();
    setNotifications(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      removeNotification(id);
    }, 5000);
  };

  const removeNotification = (id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  async function handleOnSuccess() {
    await fetchCampaignData();
    await refetchBalance();
    setAmount("");
    setShowConfirmation(false);
    addNotification("success", "Transaction successful! Your donation has been recorded.");
  }

  function handleOnError(error: any) {
    console.error("Transaction failed", error);
    addNotification("error", "Transaction failed. Please try again.");
  }

  async function fetchCampaignData() {
    if (!contract) return;

    try {
      const isInit = await contract.get_is_already_init();
      if (!isInit.result) {
        console.warn("Contract not initialized yet");
        return;
      }

      const [totalTx, goalTx, deadlineTx, donationTx, goalReachedTx, endedTx, progressTx] = await Promise.all([
        contract.get_total_raised(),
        contract.get_goal(),
        contract.get_deadline(),
        contract.get_donation({ donor: address }),
        contract.is_goal_reached(),
        contract.is_ended(),
        contract.get_progress_percentage(),
      ]);

      setPreviousTotal(total);
      const newTotal = Number(totalTx.result);
      setTotal(newTotal);
      setGoal(Number(goalTx.result));
      
      const deadlineTimestamp = Number(deadlineTx.result);
      setDeadline(deadlineTimestamp);
      
      // Estimate started_at (7 days before deadline)
      const estimatedStart = deadlineTimestamp - (7 * 24 * 60 * 60);
      setStartedAt(estimatedStart);
      
      setUserDonation(Number(donationTx.result));
      
      const goalReached = goalReachedTx.result;
      const ended = endedTx.result;
      
      // Show notification when goal is reached
      if (goalReached && !isGoalReached) {
        addNotification("success", "🎉 Campaign goal has been reached!");
      }
      
      // Show notification when campaign ends
      if (ended && !isEnded) {
        addNotification("info", "Campaign has ended.");
      }
      
      setIsGoalReached(goalReached);
      setIsEnded(ended);
      setProgressPercentage(Number(progressTx.result));

    } catch (err) {
      console.error("Failed to fetch campaign data", err);
      addNotification("error", "Failed to fetch campaign data");
    }
  }

  async function handleDonateClick() {
    if (!isConnected || !contract) {
      addNotification("warning", "Please connect your wallet first");
      return;
    }
    if (!amount.trim()) {
      addNotification("warning", "Please enter an amount");
      return;
    }

    const xlmAmount = parseFloat(amount.trim());
    if (isNaN(xlmAmount) || xlmAmount <= 0) {
      addNotification("error", "Please enter a valid amount");
      return;
    }

    // Show confirmation if goal is reached
    if (isGoalReached) {
      setShowConfirmation(true);
      return;
    }

    await executeDonation();
  }

  async function executeDonation() {
    if (!contract) return;

    try {
      const xlmAmount = parseFloat(amount.trim());
      const stroopsAmount = Math.floor(xlmAmount * 10_000_000);

      addNotification("info", "Processing your donation...");

      const tx = await contract.donate({
        donor: address,
        amount: BigInt(stroopsAmount),
      }) as any;

      await submit(tx);
    } catch (e) {
      console.error("Failed to create donation transaction", e);
      addNotification("error", "Failed to create donation transaction");
    }
  }

  async function handleRefund() {
    if (!isConnected || !contract) return;
    
    setIsRefunding(true);
    addNotification("info", "Processing refund...");
    
    try {
      const tx = await contract.refund({
        donor: address,
      }) as any;

      await submit(tx);
      addNotification("success", "Refund successful!");
    } catch (e) {
      console.error("Failed to refund", e);
      addNotification("error", "Refund failed. Please try again.");
    } finally {
      setIsRefunding(false);
    }
  }

  useEffect(() => {
    fetchCampaignData();
    const interval = setInterval(fetchCampaignData, 10000);
    return () => clearInterval(interval);
  }, [contract, isConnected, address]);

  const formatDate = (timestamp: number) => {
    if (!timestamp) return "-";
    return new Date(timestamp * 1000).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const canRefund = isEnded && !isGoalReached && userDonation > 0;
  const timeLeft = deadline > 0 ? Math.max(0, deadline - Math.floor(Date.now() / 1000)) : 0;
  const daysLeft = Math.floor(timeLeft / 86400);
  const hoursLeft = Math.floor((timeLeft % 86400) / 3600);

  const getNotificationStyles = (type: NotificationType) => {
    switch (type) {
      case "success":
        return "bg-green-500/90 border-green-400";
      case "error":
        return "bg-red-500/90 border-red-400";
      case "warning":
        return "bg-yellow-500/90 border-yellow-400";
      case "info":
        return "bg-blue-500/90 border-blue-400";
    }
  };

  const getNotificationIcon = (type: NotificationType) => {
    switch (type) {
      case "success":
        return <CheckCircle className="size-5" />;
      case "error":
        return <AlertCircle className="size-5" />;
      case "warning":
        return <AlertCircle className="size-5" />;
      case "info":
        return <Info className="size-5" />;
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 py-12 px-4">
      {/* Notification Container */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-md">
        {notifications.map((notif) => (
          <div
            key={notif.id}
            className={`${getNotificationStyles(notif.type)} backdrop-blur-xl border-2 rounded-xl p-4 shadow-2xl flex items-center gap-3 animate-in slide-in-from-right duration-300`}
          >
            <div className="text-white">
              {getNotificationIcon(notif.type)}
            </div>
            <p className="text-white font-medium flex-1">{notif.message}</p>
            <button
              onClick={() => removeNotification(notif.id)}
              className="text-white/80 hover:text-white transition-colors"
            >
              <X className="size-5" />
            </button>
          </div>
        ))}
      </div>

      <div className="max-w-6xl mx-auto">
        {/* Header Section */}
        <div className="text-center mb-12">
          <div className="flex flex-row items-center justify-center gap-x-4 mb-4">
            <p className="text-5xl font-bold text-white">Learning</p>
            <TextRotate
              texts={["Stellar", "Rust", "Contract", "Frontend"]}
              mainClassName="bg-gradient-to-r from-blue-400 to-purple-400 text-white rounded-xl text-5xl px-8 py-4 shadow-2xl"
              transition={{ type: "spring", damping: 30, stiffness: 400 }}
              rotationInterval={2000}
            />
          </div>
          <p className="text-gray-300 text-lg mt-4">Decentralized Crowdfunding on Stellar Blockchain</p>
        </div>

        {/* Campaign Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {/* Goal Card */}
          <Card className="bg-gradient-to-br from-blue-500/20 to-blue-600/20 backdrop-blur-lg border-blue-500/30 p-6 hover:scale-105 transition-transform">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 bg-blue-500/30 rounded-lg">
                <Target className="size-6 text-blue-300" />
              </div>
              <p className="font-semibold text-white text-lg">Campaign Goal</p>
            </div>
            <p className="text-4xl font-bold text-blue-300">{(goal / 10_000_000).toFixed(2)}</p>
            <p className="text-blue-200 text-sm mt-1">XLM</p>
          </Card>

          {/* Deadline Card */}
          <Card className="bg-gradient-to-br from-orange-500/20 to-red-600/20 backdrop-blur-lg border-orange-500/30 p-6 hover:scale-105 transition-transform">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 bg-orange-500/30 rounded-lg">
                <Clock className="size-6 text-orange-300" />
              </div>
              <p className="font-semibold text-white text-lg">Deadline</p>
            </div>
            {!isEnded && timeLeft > 0 ? (
              <>
                <p className="text-3xl font-bold text-orange-300">{daysLeft}d {hoursLeft}h</p>
                <p className="text-orange-200 text-sm mt-1">Remaining</p>
              </>
            ) : (
              <>
                <p className="text-2xl font-semibold text-red-400">{isEnded ? 'Ended' : formatDate(deadline)}</p>
                <p className="text-red-200 text-sm mt-1">{formatDate(deadline)}</p>
              </>
            )}
          </Card>

          {/* Progress Card */}
          <Card className="bg-gradient-to-br from-green-500/20 to-emerald-600/20 backdrop-blur-lg border-green-500/30 p-6 hover:scale-105 transition-transform">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 bg-green-500/30 rounded-lg">
                <TrendingUp className="size-6 text-green-300" />
              </div>
              <p className="font-semibold text-white text-lg">Progress</p>
            </div>
            <p className="text-4xl font-bold text-green-300">{progressPercentage}%</p>
            {isGoalReached && (
              <p className="text-green-400 text-sm mt-1 font-semibold">✓ Goal Reached!</p>
            )}
          </Card>
        </div>

        {/* Campaign Details Section */}
        <Card className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 backdrop-blur-xl border-slate-700/50 p-8 shadow-2xl mb-8">
          <h2 className="text-2xl font-bold text-white mb-6 flex items-center gap-2">
            <div className="p-2 bg-indigo-500/30 rounded-lg">
              <TrendingUp className="size-6 text-indigo-300" />
            </div>
            Campaign Status Details
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Status Badge */}
            <div className="p-4 bg-gradient-to-br from-purple-500/10 to-pink-500/10 rounded-xl border border-purple-500/20">
              <p className="text-xs text-gray-400 mb-1">Campaign Status</p>
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${isEnded ? 'bg-red-500' : 'bg-green-500'} animate-pulse`}></div>
                <p className={`text-lg font-bold ${isEnded ? 'text-red-400' : 'text-green-400'}`}>
                  {isEnded ? 'Ended' : 'Active'}
                </p>
              </div>
            </div>

            {/* Total Raised */}
            <div className="p-4 bg-gradient-to-br from-blue-500/10 to-cyan-500/10 rounded-xl border border-blue-500/20">
              <p className="text-xs text-gray-400 mb-1">Total Raised</p>
              <p className="text-2xl font-bold text-blue-300">
                {(total / 10_000_000).toFixed(4)}
              </p>
              <p className="text-xs text-blue-200">XLM</p>
            </div>

            {/* Remaining Amount */}
            <div className="p-4 bg-gradient-to-br from-orange-500/10 to-red-500/10 rounded-xl border border-orange-500/20">
              <p className="text-xs text-gray-400 mb-1">Remaining to Goal</p>
              <p className="text-2xl font-bold text-orange-300">
                {Math.max(0, (goal - total) / 10_000_000).toFixed(4)}
              </p>
              <p className="text-xs text-orange-200">XLM</p>
            </div>

            {/* Time Remaining */}
            <div className="p-4 bg-gradient-to-br from-green-500/10 to-emerald-500/10 rounded-xl border border-green-500/20">
              <p className="text-xs text-gray-400 mb-1">Time Status</p>
              {!isEnded && timeLeft > 0 ? (
                <>
                  <p className="text-2xl font-bold text-green-300">{daysLeft}d {hoursLeft}h</p>
                  <p className="text-xs text-green-200">Remaining</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold text-red-400">Expired</p>
                  <p className="text-xs text-red-200">Campaign ended</p>
                </>
              )}
            </div>
          </div>

          {/* Additional Info Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
            <div className="p-4 bg-slate-700/30 rounded-xl border border-slate-600/30">
              <p className="text-xs text-gray-400 mb-1">Started At</p>
              <p className="text-sm font-medium text-gray-300">{formatDate(startedAt)}</p>
            </div>
            
            <div className="p-4 bg-slate-700/30 rounded-xl border border-slate-600/30">
              <p className="text-xs text-gray-400 mb-1">Deadline Date</p>
              <p className="text-sm font-medium text-gray-300">{formatDate(deadline)}</p>
            </div>
            
            <div className="p-4 bg-slate-700/30 rounded-xl border border-slate-600/30">
              <p className="text-xs text-gray-400 mb-1">Goal Achievement</p>
              <div className="flex items-center gap-2">
                {isGoalReached ? (
                  <>
                    <span className="text-xl">✓</span>
                    <span className="text-sm font-bold text-green-400">Achieved</span>
                  </>
                ) : (
                  <>
                    <span className="text-xl">⏳</span>
                    <span className="text-sm font-medium text-orange-400">In Progress</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Donation Card */}
          <div className="lg:col-span-2">
            <Card className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 backdrop-blur-xl border-slate-700/50 p-8 shadow-2xl">
              <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-purple-500/30 rounded-xl">
                  <Donut className="size-7 text-purple-300" />
                </div>
                <p className="text-2xl font-bold text-white">Donate to Campaign</p>
              </div>

              {/* Wallet Balance */}
              <div className="flex flex-row justify-between items-center p-4 bg-gradient-to-r from-purple-500/10 to-blue-500/10 rounded-xl mb-6 border border-purple-500/20">
                <div className="flex flex-row items-center gap-4">
                  <div className="p-2 bg-purple-500/20 rounded-full">
                    <Wallet className="size-6 text-purple-300" />
                  </div>
                  <div>
                    <p className="text-gray-400 text-xs">Your Balance</p>
                    <p className="font-semibold text-white text-lg">XLM Wallet</p>
                  </div>
                </div>
                <div className="text-right">
                  {!isConnected && <span className="text-gray-400">Connect wallet</span>}
                  {isConnected && balance === "-" && <span className="text-gray-400">-</span>}
                  {isConnected && balance !== "-" && (
                    <div>
                      <p className="text-2xl font-bold text-purple-300">{balance}</p>
                      <p className="text-purple-200 text-sm">XLM</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Your Donation Info */}
              {isConnected && userDonation > 0 && (
                <div className="p-4 bg-gradient-to-r from-blue-500/20 to-cyan-500/20 rounded-xl mb-6 border border-blue-500/30">
                  <p className="text-sm text-blue-200 mb-1">Your Total Donation</p>
                  <p className="text-3xl font-bold text-blue-300">
                    {(userDonation / 10_000_000).toFixed(7)} XLM
                  </p>
                </div>
              )}

              {/* Confirmation Dialog */}
              {showConfirmation && (
                <div className="mb-6 p-6 bg-gradient-to-r from-yellow-500/20 to-orange-500/20 border-2 border-yellow-500/50 rounded-xl animate-in slide-in-from-top duration-300">
                  <div className="flex items-start gap-3 mb-4">
                    <AlertCircle className="size-6 text-yellow-400 mt-1 flex-shrink-0" />
                    <div>
                      <p className="text-lg font-bold text-yellow-300 mb-2">⚠️ Goal Already Reached!</p>
                      <p className="text-sm text-yellow-200">
                        The campaign has already reached its funding goal of {(goal / 10_000_000).toFixed(2)} XLM. 
                        Your donation of {amount} XLM will exceed the target. Do you still want to proceed?
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Button
                      className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold py-4 rounded-xl"
                      onClick={executeDonation}
                      disabled={isSubmitting}
                    >
                      Yes, Donate Anyway
                    </Button>
                    <Button
                      variant="outline"
                      className="flex-1 bg-slate-700/50 border-2 border-slate-500 text-white hover:bg-slate-600/50 font-bold py-4 rounded-xl"
                      onClick={() => setShowConfirmation(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {/* Donation Input */}
              {!showConfirmation && (
                <div className="flex flex-col gap-3 mb-6">
                  <label className="text-sm font-semibold text-gray-300">Amount (XLM)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.001"
                    onChange={(e) => setAmount(e.target.value)}
                    value={amount}
                    disabled={isSubmitting || isEnded}
                    className="bg-slate-700/50 border-slate-600 text-white placeholder:text-gray-500 text-lg p-6 rounded-xl focus:border-purple-500 focus:ring-purple-500/50"
                  />
                </div>
              )}

              {/* Action Buttons */}
              {!showConfirmation && (
                <div className="flex flex-col gap-3">
                  <Button
                    className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white font-semibold text-lg py-6 rounded-xl shadow-lg hover:shadow-purple-500/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={handleDonateClick}
                    disabled={!isConnected || isSubmitting || !amount.trim() || isEnded}
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">
                        <RefreshCw className="size-5 animate-spin" />
                        Processing...
                      </span>
                    ) : isEnded ? (
                      "Campaign Ended"
                    ) : (
                      "Submit Donation"
                    )}
                  </Button>

                  {canRefund && (
                    <Button
                      variant="outline"
                      className="w-full bg-orange-500/20 border-orange-500 text-orange-300 hover:bg-orange-500/30 font-semibold text-lg py-6 rounded-xl flex items-center justify-center gap-2"
                      onClick={handleRefund}
                      disabled={isRefunding}
                    >
                      <RefreshCw className={`size-5 ${isRefunding ? 'animate-spin' : ''}`} />
                      {isRefunding ? "Processing Refund..." : "Claim Refund"}
                    </Button>
                  )}
                </div>
              )}

              {canRefund && !showConfirmation && (
                <div className="mt-4 p-3 bg-orange-500/10 border border-orange-500/30 rounded-lg">
                  <p className="text-sm text-center text-orange-300">
                    ⚠️ Campaign failed to reach goal. You can claim your refund.
                  </p>
                </div>
              )}
            </Card>
          </div>

          {/* Total Donations Display */}
          <div className="lg:col-span-1">
            <Card className="bg-gradient-to-br from-slate-800/80 to-slate-900/80 backdrop-blur-xl border-slate-700/50 p-8 shadow-2xl h-full flex flex-col justify-center items-center">
              <p className="text-gray-400 text-sm uppercase tracking-wider mb-2">Total Raised</p>
              <p className="text-6xl font-bold bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent mb-2">
                {(total / 10_000_000).toFixed(2)}
              </p>
              <p className="text-gray-300 text-2xl mb-4">XLM</p>
              
              {previousTotal > 0 && previousTotal !== total && (
                <div className="mb-4 px-4 py-2 bg-green-500/20 rounded-full border border-green-500/30">
                  <p className="text-sm text-green-300 font-semibold">
                    +{((total - previousTotal) / 10_000_000).toFixed(7)} XLM
                  </p>
                </div>
              )}
              
              {/* Progress Bar */}
              <div className="w-full">
                <div className="w-full h-3 bg-slate-700/50 rounded-full overflow-hidden shadow-inner">
                  <div 
                    className="h-full bg-gradient-to-r from-blue-500 via-purple-500 to-pink-500 transition-all duration-700 ease-out shadow-lg"
                    style={{ width: `${Math.min(progressPercentage, 100)}%` }}
                  />
                </div>
                <p className="text-center text-sm text-gray-400 mt-2">
                  {(total / 10_000_000).toFixed(2)} / {(goal / 10_000_000).toFixed(2)} XLM
                </p>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}