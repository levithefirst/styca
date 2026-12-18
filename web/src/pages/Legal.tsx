import { useTitle } from "../hooks";
import { Link } from "../router";

export function Privacy() {
  useTitle("Privacy | Styca", "What Styca stores and what it does not.");
  return (
    <div className="mx-auto max-w-2xl px-5 pt-12 sm:px-8 sm:pt-20 [&_p]:mt-3">
      <h1 className="text-5xl">Privacy</h1>
      <p>Styca has no accounts, no sign-up and no wallet connect. We do not use cookies, ads or third party analytics.</p>
      <p>
        To stop one visitor from draining the demo channel, the server keeps a one-way hash of your IP address next to each demo shift you
        start. We cannot turn it back into your IP address. Your browser keeps the id of your current demo shift and your light or dark choice
        on your device.
      </p>
      <p>Payments in the demo are between our own two test nodes. They carry no personal data. Every payment is listed publicly on the receipts page.</p>
      <p>Last updated 18 Dec 2026.</p>
    </div>
  );
}

export function Terms() {
  useTitle("Terms | Styca", "Terms of use for the Styca demo.");
  return (
    <div className="mx-auto max-w-2xl px-5 pt-12 sm:px-8 sm:pt-20 [&_p]:mt-3">
      <h1 className="text-5xl">Terms</h1>
      <p>Styca is a demo built for the Nervos Fiber Network hackathon. It runs on CKB testnet. Test CKB has no value and no real money moves.</p>
      <p>Dollar amounts are for illustration, at a fixed demo rate. Nothing here is a financial, payroll or wage product, and nothing here is advice.</p>
      <p>Please do not try to overload the demo. Shift starts are rate limited so everyone gets a turn.</p>
      <p>The demo is provided as is, with no warranty. Last updated 18 Dec 2026.</p>
    </div>
  );
}

export function NotFound() {
  useTitle("Page not found | Styca");
  return (
    <div className="mx-auto max-w-2xl px-5 pt-16 sm:px-8 sm:pt-24">
      <h1 className="text-5xl">This page clocked out.</h1>
      <p className="mt-3 text-lg text-muted">There is nothing at this address.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/judges" className="btn btn-primary">Watch a live paycheck</Link>
        <Link to="/" className="btn btn-ghost">Go home</Link>
      </div>
    </div>
  );
}
