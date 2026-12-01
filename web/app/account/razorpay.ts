type PaymentResult = { razorpay_payment_id: string; razorpay_signature: string };
type Options = { key: string; order_id: string; amount: number; currency: string };
type CheckoutInstance = { open: () => void; on: (event: string, callback: () => void) => void };
declare global {
  interface Window { Razorpay?: new (options: object) => CheckoutInstance; }
}
let loading: Promise<void> | null = null;
async function loadCheckout() {
  if (window.Razorpay) return;
  if (!loading) loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => { loading = null; script.remove(); reject(new Error("Could not load Razorpay. Please retry.")); };
    document.head.appendChild(script);
  });
  await loading;
}
export async function openPayment(options: Options): Promise<PaymentResult | null> {
  await loadCheckout();
  return new Promise((resolve, reject) => {
    if (!window.Razorpay) { reject(new Error("Razorpay checkout is unavailable")); return; }
    const checkout = new window.Razorpay({
      ...options, name: "Field & Trail", description: "Test payment · no goods shipped",
      theme: { color: "#173a36" }, handler: (result: PaymentResult) => resolve(result),
      modal: { ondismiss: () => resolve(null) },
    });
    checkout.open();
  });
}
