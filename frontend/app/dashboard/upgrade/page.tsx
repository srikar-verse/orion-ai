"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "../../../context/AuthContext";
import { api } from "../../../services/api";
import { 
  Zap, 
  Check, 
  CreditCard, 
  Lock, 
  AlertCircle,
  Sparkles,
  User,
  Loader2
} from "lucide-react";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";

export default function UpgradePage() {
  const { user, upgradeToProState } = useAuth();
  
  const [loading, setLoading] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [isPro, setIsPro] = useState(user?.tier === "pro");

  // Mock Card Form state
  const [cardNumber, setCardNumber] = useState("4242 •••• •••• 4242");
  const [cardExpiry, setCardExpiry] = useState("12/29");
  const [cardCvc, setCardCvc] = useState("422");
  const [cardName, setCardName] = useState(user?.username || "Developer Guest");
  const [paymentProcessing, setPaymentProcessing] = useState(false);

  useEffect(() => {
    if (user) {
      setIsPro(user.tier === "pro");
    }
  }, [user]);

  const handleCheckoutTrigger = async () => {
    setLoading(true);
    try {
      await api.post("/api/stripe/checkout", { plan: "pro" });
      setCheckoutOpen(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to contact billing server");
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentProcessing(true);
    const toastId = toast.loading("Verifying Stripe payment credentials...");

    setTimeout(async () => {
      try {
        await api.post("/api/stripe/upgrade", {});
        upgradeToProState();
        setIsPro(true);
        setCheckoutOpen(false);
        toast.success("Successfully upgraded to Orion Pro! 🌌", { id: toastId });
      } catch (err: any) {
        toast.error(err.message || "Payment authorization failed", { id: toastId });
      } finally {
        setPaymentProcessing(false);
      }
    }, 1800);
  };

  const handleDowngrade = async () => {
    if (!confirm("Are you sure you want to cancel your Orion Pro subscription?")) return;
    setLoading(true);
    try {
      await api.post("/api/stripe/downgrade", {});
      window.location.reload();
      toast.success("Downgraded to free plan");
    } catch (err: any) {
      toast.error(err.message || "Failed to process cancellation");
    } finally {
      setLoading(false);
    }
  };

  const freeFeatures = [
    "20 streaming chats / day limit",
    "5 reference uploads / day limit",
    "Standard system response latency",
    "Community web guides support"
  ];

  const proFeatures = [
    "Unlimited streaming chats",
    "Unlimited reference uploads (10MB)",
    "A100 compute cluster priority response",
    "Advanced Code Intellisense",
    "Workspace template compilation suite",
    "Stripe billing invoices",
    "Pro account badge selector",
    "24/7 dedicated engineering SLA support"
  ];

  return (
    <div className="space-y-6">
      
      {/* Title */}
      <div className="text-center max-w-lg mx-auto py-4">
        <h2 className="text-xl md:text-2xl font-black font-outfit text-white mb-2">
          Elevate Your Workspace Plan
        </h2>
        <p className="text-xs text-white/40 leading-relaxed font-semibold">
          Unlock unlimited AI compute metrics, enable files indexing OCR, and prioritize server lanes instantly.
        </p>
      </div>

      {/* Grid: Plan Options */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl mx-auto">
        
        {/* Free Plan */}
        <div className="bg-[#130f2c] border border-white/5 rounded-3xl p-6 relative overflow-hidden flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold text-white font-outfit">Orion Developer</h3>
              <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-white/5 text-white/40">CURRENT</span>
            </div>

            <div className="mb-6">
              <span className="text-3xl font-extrabold text-white font-outfit">$0</span>
              <span className="text-xs text-white/40 font-semibold"> / month</span>
            </div>

            <ul className="space-y-3.5 mb-8">
              {freeFeatures.map((f, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-white/50 font-medium">
                  <Check className="w-4 h-4 text-white/40 shrink-0 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          <button
            disabled
            className="w-full text-center text-xs font-bold py-2.5 bg-white/5 text-white/30 rounded-xl cursor-not-allowed uppercase"
          >
            Included in your plan
          </button>
        </div>

        {/* Pro Plan */}
        <div className="bg-[#130f2c] border border-violet-500/20 rounded-3xl p-6 relative overflow-hidden flex flex-col justify-between shadow-lg shadow-violet-500/5">
          {/* Top border strip */}
          <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-violet-500 to-fuchsia-500" />
          
          <div>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-bold text-white font-outfit flex items-center gap-1.5">
                Orion Pro <Zap className="w-4 h-4 text-amber-400 fill-amber-400" />
              </h3>
              <span className="text-[8px] font-black px-2 py-0.5 rounded bg-violet-600 text-white tracking-widest">POPULAR</span>
            </div>

            <div className="mb-6">
              <span className="text-3xl font-extrabold text-white font-outfit">$20</span>
              <span className="text-xs text-white/40 font-semibold"> / month</span>
            </div>

            <ul className="space-y-3.5 mb-8">
              {proFeatures.map((f, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-white/70 font-semibold">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          {isPro ? (
            <button
              onClick={handleDowngrade}
              disabled={loading}
              className="w-full text-center text-xs font-bold py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-xl transition-all active:scale-[0.98] uppercase"
            >
              {loading ? "Processing..." : "Downgrade Subscription"}
            </button>
          ) : (
            <button
              onClick={handleCheckoutTrigger}
              disabled={loading}
              className="w-full text-center text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white py-2.5 rounded-xl transition-all shadow-md active:scale-[0.98] uppercase"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin mx-auto" />
              ) : (
                "Upgrade to Orion Pro"
              )}
            </button>
          )}
        </div>
      </div>

      {/* Stripe Sandbox Checkout modal */}
      <AnimatePresence>
        {checkoutOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md px-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#130f2c] w-full max-w-md rounded-3xl overflow-hidden shadow-2xl relative border border-white/5"
            >
              
              <div className="bg-[#0f0b24] px-6 py-4 border-b border-white/5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-gradient-to-tr from-violet-600 to-fuchsia-600 flex items-center justify-center">
                    <span className="text-white font-extrabold text-xs font-outfit">O</span>
                  </div>
                  <span className="text-[10px] font-black text-white tracking-widest uppercase">Stripe Sandbox checkout</span>
                </div>
                <button 
                  onClick={() => setCheckoutOpen(false)}
                  className="text-white/40 hover:text-white text-xs font-bold hover:bg-white/5 px-2 py-0.5 rounded-lg"
                >
                  Cancel
                </button>
              </div>

              <form onSubmit={handleCompletePayment} className="p-6 space-y-4">
                
                <div className="flex gap-2.5 items-center p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-400">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <p className="text-[9px] font-semibold leading-relaxed text-left">
                    <span className="font-bold">Stripe Sandbox parameters active.</span> Pre-filled cards verification keys are loaded for checkout testing.
                  </p>
                </div>

                <div className="space-y-1.5 text-left">
                  <label className="block text-[9px] font-bold text-white/40 uppercase">Cardholder Name</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/30">
                      <User className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={cardName}
                      onChange={(e) => setCardName(e.target.value)}
                      className="w-full bg-[#0c091f] border border-white/5 focus:border-violet-500 rounded-xl py-2.5 pl-10 pr-4 text-xs text-white outline-none"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5 text-left">
                  <label className="block text-[9px] font-bold text-white/40 uppercase">Card Number</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/30">
                      <CreditCard className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full bg-[#0c091f] border border-white/5 focus:border-violet-500 rounded-xl py-2.5 pl-10 pr-4 text-xs text-white outline-none"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 text-left">
                  <div className="space-y-1.5">
                    <label className="block text-[9px] font-bold text-white/40 uppercase">Expiration (MM/YY)</label>
                    <input
                      type="text"
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      className="w-full bg-[#0c091f] border border-white/5 focus:border-violet-500 rounded-xl py-2.5 px-3.5 text-xs text-white outline-none"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[9px] font-bold text-white/40 uppercase">CVC / CVV</label>
                    <input
                      type="password"
                      value={cardCvc}
                      onChange={(e) => setCardCvc(e.target.value)}
                      className="w-full bg-[#0c091f] border border-white/5 focus:border-violet-500 rounded-xl py-2.5 px-3.5 text-xs text-white outline-none"
                      maxLength={4}
                      required
                    />
                  </div>
                </div>

                <div className="flex gap-2 items-center justify-center text-[9px] text-white/30 py-2 border-t border-white/5 mt-4">
                  <Lock className="w-3.5 h-3.5" /> Encrypted Sandbox processing gateways
                </div>

                <button
                  type="submit"
                  disabled={paymentProcessing}
                  className="w-full bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-xl py-3 flex items-center justify-center gap-1.5 shadow active:scale-[0.98]"
                >
                  {paymentProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Authorizing Payment...
                    </>
                  ) : (
                    "Authorize Sandbox Checkout"
                  )}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
