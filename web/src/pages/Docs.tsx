import { useTitle } from "../hooks";
import { Link } from "../router";
import { SavingsCalculator } from "../components/SavingsCalculator";

function Architecture() {
  return (
    <figure className="panel overflow-x-auto p-4" tabIndex={0} role="region" aria-label="Architecture diagram, scrolls sideways on small screens">
      <svg viewBox="0 0 760 360" role="img" aria-labelledby="arch-t arch-d" className="h-auto w-full min-w-[620px]" fontFamily="ui-sans-serif, system-ui, sans-serif">
        <title id="arch-t">Styca architecture</title>
        <desc id="arch-d">
          A browser talks to the Styca server over HTTPS. The server keeps a SQLite ledger and calls two Fiber nodes over localhost JSON-RPC:
          node A for the employer and node B for the worker. The two nodes share one payment channel, opened once by a funding transaction on CKB testnet.
        </desc>
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="var(--muted)" />
          </marker>
        </defs>
        <g fontSize="14" fill="var(--text)">
          <rect x="20" y="40" width="150" height="70" rx="8" fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
          <text x="95" y="70" textAnchor="middle" fontWeight="600">Browser</text>
          <text x="95" y="90" textAnchor="middle" fill="var(--muted)" fontSize="12">/judges, /try, /proof</text>

          <rect x="250" y="25" width="230" height="100" rx="8" fill="var(--surface)" stroke="var(--text)" strokeWidth="1.5" />
          <text x="365" y="55" textAnchor="middle" fontWeight="600">Styca server (Node)</text>
          <text x="365" y="76" textAnchor="middle" fill="var(--muted)" fontSize="12">hour clock, payout engine,</text>
          <text x="365" y="93" textAnchor="middle" fill="var(--muted)" fontSize="12">exactly-once keys, float checks</text>

          <rect x="560" y="40" width="180" height="70" rx="8" fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
          <text x="650" y="70" textAnchor="middle" fontWeight="600">Ledger (SQLite)</text>
          <text x="650" y="90" textAnchor="middle" fill="var(--muted)" fontSize="12">shift:hour:tick keys</text>

          <rect x="150" y="190" width="190" height="80" rx="8" fill="var(--surface)" stroke="var(--paid)" strokeWidth="2" />
          <text x="245" y="222" textAnchor="middle" fontWeight="600">Fiber node A</text>
          <text x="245" y="242" textAnchor="middle" fill="var(--muted)" fontSize="12">employer, pays</text>

          <rect x="420" y="190" width="190" height="80" rx="8" fill="var(--surface)" stroke="var(--paid)" strokeWidth="2" />
          <text x="515" y="222" textAnchor="middle" fontWeight="600">Fiber node B</text>
          <text x="515" y="242" textAnchor="middle" fill="var(--muted)" fontSize="12">worker, makes invoices</text>

          <rect x="150" y="310" width="460" height="40" rx="8" fill="var(--wash)" stroke="var(--border)" />
          <text x="380" y="335" textAnchor="middle" fontSize="13">CKB testnet: one funding transaction opens the channel</text>
        </g>
        <g stroke="var(--muted)" strokeWidth="1.5" fill="none">
          <path d="M170 75H246" markerEnd="url(#arr)" markerStart="url(#arr)" />
          <path d="M480 75H556" markerEnd="url(#arr)" />
          <path d="M320 125L260 186" markerEnd="url(#arr)" />
          <path d="M410 125L490 186" markerEnd="url(#arr)" />
          <path d="M340 230H416" stroke="var(--paid)" strokeWidth="3" markerEnd="url(#arr)" />
          <path d="M245 270V306M515 270V306" strokeDasharray="4 4" />
        </g>
        <g fontSize="11" fill="var(--muted)">
          <text x="208" y="66" textAnchor="middle">HTTPS</text>
          <text x="236" y="160">JSON-RPC, localhost</text>
          <text x="458" y="160">JSON-RPC, localhost</text>
          <text x="378" y="222" textAnchor="middle" fill="var(--paid)" fontWeight="600">channel</text>
          <text x="378" y="252" textAnchor="middle">each hour paid here</text>
        </g>
      </svg>
      <figcaption className="mt-2 text-sm text-muted">Only the server's HTTP port is public. Node RPC listens on 127.0.0.1.</figcaption>
    </figure>
  );
}

const REAL = [
  "Two fnn v0.10.1 nodes on CKB testnet, run by us (no shared public service)",
  "Channel opening and its funding transaction on CKB testnet",
  "Every hourly paycheck and every live pay step: a real Fiber payment",
  "Payment hashes, fees and settle times, as reported by the nodes",
  "Worker balance changes, read from the nodes' channel state",
  "Switch off and restart recovery, with exactly-once payout",
  "Demo refills from the worker node back to the employer node",
  "Outside invoices: the employer node pays a Fiber testnet invoice you make, within small caps",
];
const SIMPLIFIED = [
  "A demo hour lasts 8 seconds (/judges) or 30 seconds (/try), not 60 minutes",
  "Dollar amounts use a fixed demo rate (1 CKB = $0.10). Settlement is in testnet CKB",
  "Employer and worker are seeded (Maya's Cafe and Maya). No onboarding flow",
  "Time tracking: the hour is counted by our server clock, not a time clock or POS",
  "Both nodes run on the same server. In production the worker would run or choose their own node or wallet",
  "No cashing out to a bank, no taxes, no payroll compliance",
  "Switch off employer server halts the employer's payout service for your shift. The Fiber nodes keep running for other visitors",
];

export function Docs() {
  useTitle("How Styca works: Fiber channels, invoices and receipts | Styca", "How Styca pays every finished hour over Fiber Network on CKB testnet: nodes, channel, invoices, payments, receipts, and what is real versus simplified.");
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="text-4xl sm:text-5xl">How Styca works</h1>
      <nav aria-label="On this page" className="mt-6 rounded-lg bg-wash p-4 text-[0.975rem]">
        <ul className="grid gap-1 sm:grid-cols-2">
          {[
            ["plain", "In plain words"],
            ["fiber", "How Fiber is used"],
            ["arch", "Architecture"],
            ["once", "Paid once, never twice"],
            ["float", "Payroll float"],
            ["honesty", "What is real, what is simplified"],
            ["claims", "What we do not claim"],
            ["market", "Market notes"],
            ["roadmap", "Pilot roadmap"],
          ].map(([id, t]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex min-h-11 items-center">{t}</a></li>
          ))}
        </ul>
      </nav>

      <div className="docs mt-10 space-y-14 text-[1.05rem] leading-relaxed [&_h2]:text-3xl [&_h3]:mt-6 [&_h3]:text-xl [&_p]:mt-3 [&_li]:mt-1">
        <section id="plain" className="scroll-mt-24">
          <h2>In plain words</h2>
          <p>
            Hourly workers usually wait one or two weeks for pay they earned today. Apps that pay early charge a fee for it, often $1.50 to
            $9.74 a transfer. Styca pays each hour the moment it ends, with no fee.
          </p>
          <p>
            The shop and the worker each have a Fiber node. They open one payment channel, once. When an hour ends, the shop's node pays the
            worker's node over that channel. The money moves in a fraction of a second and the fee is zero, because the two nodes are directly
            connected. The worker gets a receipt for every hour, with a receipt number anyone can check.
          </p>
        </section>

        <section id="fiber" className="scroll-mt-24">
          <h2>How Fiber is used</h2>
          <h3>1. Two nodes</h3>
          <p>
            We run two fnn v0.10.1 nodes on CKB testnet: node A for the employer and node B for the worker. Each has its own throwaway testnet
            key. Their JSON-RPC listens on 127.0.0.1 only.
          </p>
          <h3>2. One channel</h3>
          <p>
            Node A connects to node B (<code>connect_peer</code>) and opens a channel (<code>open_channel</code>) with CKB from its on-chain
            balance. The funding transaction lands on CKB testnet. When both nodes report <code>ChannelReady</code>, payroll can start. Channels
            are opened ahead of time, never during a demo.
          </p>
          <h3>3. One invoice per payment</h3>
          <p>
            For each hour (and each live pay step), node B creates an invoice with <code>new_invoice</code>: the amount in shannons, currency
            <code> Fibt</code>, and a description like "Styca shift s_abc hour 2". The invoice carries a payment hash.
          </p>
          <h3>4. The payment</h3>
          <p>
            Node A pays that invoice with <code>send_payment</code>. The server polls <code>get_payment</code> until the status is
            <code> Success</code>, and records the fee the node reports (0 for a direct channel) and the time it took. Then it checks
            <code> get_invoice</code> on node B, which reports <code>Paid</code>.
          </p>
          <h3>5. The receipt</h3>
          <p>
            The payment hash is the receipt number. Every payment is listed on <Link to="/proof">/proof</Link> with its hash, amount, fee,
            settle time and channel id, and can be exported as CSV or JSON.
          </p>
          <h3>Measured</h3>
          <p>
            With both nodes on one machine, payments settle in about 65 ms from <code>send_payment</code> to <code>Success</code>, and an hour is
            paid about 100 ms after it ends. The live medians are on the home page and on <Link to="/proof">/proof</Link>, computed from the payment log.
          </p>
        </section>

        <section id="arch" className="scroll-mt-24">
          <h2>Architecture</h2>
          <div className="mt-4"><Architecture /></div>
          <p>
            One small Node server runs the hour clock and the payout engine, keeps the ledger in SQLite, and serves this site. A supervisor
            script runs the two fnn nodes and the server in one container, with node data, keys and the ledger on a persistent volume.
          </p>
        </section>

        <section id="once" className="scroll-mt-24">
          <h2>Paid once, never twice</h2>
          <p>Every payout has a key: shift id plus hour number, plus a step number for live pay. Two layers make each key pay exactly once:</p>
          <ol className="ml-5 list-decimal">
            <li>The ledger row for a key is written before any money moves, and a key can only be written once.</li>
            <li>
              The worker's invoice is saved on that row before it is paid. After a crash or restart, the server asks the employer node about that
              payment hash. If the node already paid it, the server records it. If not, it pays the same invoice. Fiber never settles one invoice
              twice, so even a confused server cannot pay an hour twice.
            </li>
          </ol>
          <p>
            Switching off the employer server in the demo stops the payout service for that shift while Maya keeps working. On restart, the
            hours that ended while it was off are paid once. The test suite kills the real server process mid-shift and checks that each hour was
            paid exactly once and that the worker node's balance went up by exactly what the ledger says.
          </p>
        </section>

        <section id="float" className="scroll-mt-24">
          <h2>Payroll float</h2>
          <p>
            The employer's side of the channel is its payroll float: money ready to pay hours. Before each payment the server checks it. If it
            is too low, the shift stops safely with a clear message, and every payment made before that point stays paid. Nothing crashes and
            nothing is faked. The operator tops it up by having the worker node send demo pay back (testnet only) or by opening a fresh channel.
          </p>
        </section>

        <section id="honesty" className="scroll-mt-24">
          <h2>What is real, what is simplified</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border-2 border-paid p-4">
              <h3 className="!mt-0 text-paid">Real</h3>
              <ul className="ml-5 list-disc">{REAL.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
            <div className="rounded-lg border border-line p-4">
              <h3 className="!mt-0">Simplified or out of scope</h3>
              <ul className="ml-5 list-disc">{SIMPLIFIED.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          </div>
          <p>No payment in this app is mocked or simulated. If a payment cannot be made, the app shows the error.</p>
        </section>

        <section id="claims" className="scroll-mt-24">
          <h2>What we do not claim</h2>
          <ul className="ml-5 list-disc">
            <li>This is a test network demo. No real money moves and nothing here is a financial product.</li>
            <li>We do not claim fees are always zero. They are zero between two directly connected nodes; a payment routed through other nodes can carry a small routing fee.</li>
            <li>The settle times shown are measured with both nodes on one server. Across the internet they will be longer.</li>
            <li>We do not handle wages law, tax withholding or bank payouts. A real launch needs a licensed payroll or payments partner.</li>
            <li>Demo dollar values use a fixed demo rate, not a market price.</li>
          </ul>
        </section>

        <section id="market" className="scroll-mt-24">
          <h2>Market notes</h2>

          <h3>Who it is for</h3>
          <p>
            Small retail and hospitality shops and local staffing agencies with 10 to 150 hourly staff, and the hourly workers they pay. These
            employers run payroll weekly or every two weeks. Their staff are the people most likely to pay a fee to get their own pay early.
          </p>

          <h3>Market size</h3>
          <p>
            In 2024, 80.3 million workers age 16 and older in the United States were paid hourly rates, 55.6 percent of all wage and salary
            workers (U.S. Bureau of Labor Statistics,{" "}
            <a href="https://www.bls.gov/opub/reports/minimum-wage/2024/home.htm" rel="noopener">
              Characteristics of minimum wage workers, 2024
            </a>
            ). That is the pool of people who could be paid by the hour. It is not a forecast of how many Styca will reach.
          </p>

          <h3>The problem, with sources</h3>
          <ul className="ml-5 list-disc">
            <li>
              The South Carolina Department of Consumer Affairs{" "}
              <a href="https://consumer.sc.gov/sites/consumer/files/Documents/Reports/2025%20EWA%20Report%20Draft%20FINAL.pdf" rel="noopener">
                2025 Earned Wage Access Data Report
              </a>{" "}
              (31 Mar 2026) found that consumers paid fees or tips in 79% of early-pay transfers, and that fees ranged from $1.50 to $9.74 per
              transaction.
            </li>
            <li>
              On 14 Apr 2025 the New York Attorney General{" "}
              <a href="https://ag.ny.gov/press-release/2025/attorney-general-james-sues-payday-lending-companies-exploiting-workers-illegal" rel="noopener">
                sued DailyPay and MoneyLion
              </a>
              , saying their fees amount to annual interest rates "frequently up to 750 percent".
            </li>
          </ul>

          <h3>Pricing and unit economics</h3>
          <p>This is a plan, not a measured result. Nobody pays Styca today.</p>
          <ul className="ml-5 list-disc">
            <li>Workers pay $0.00. No fee to be paid, no fee to see receipts.</li>
            <li>Employers pay a flat monthly fee: $49 a month for up to 25 staff, $149 a month for up to 150 staff.</li>
            <li>
              In arithmetic terms that is at most about $1.96 per worker per month on the small plan and at most about $0.99 on the large plan.
              For comparison, one early-pay transfer a week at $1.50 to $9.74 costs a worker $6 to $39 a month.
            </li>
            <li>The employer funds a weekly payroll float once, on chain, into its Fiber channel. That float is the money that pays the week's hours.</li>
          </ul>

          <h3>Why Fiber makes hourly pay workable</h3>
          <p>
            Paying every hour means many small payments. An on-chain transfer for each one pays a network fee and waits for a block every time. Card
            rails charge a percentage plus a fixed fee per payment (rates vary, and we have not benchmarked any provider), which is a poor fit
            for an $18 payment made every hour. In our measured runs a Fiber payment settles in about 65 ms from send to success and carries a
            fee of 0 shannons, because the two nodes share a channel. The channel is opened on chain once, and every hour after that is off chain.
          </p>

          <h3>Employer savings calculator</h3>
          <SavingsCalculator />

          <h3>How a worker cashes out</h3>
          <p>
            The path we are building toward: a Fiber channel carries a dollar stablecoin on CKB (USDI or RUSD) to a JoyID passkey wallet, which
            needs no seed phrase, and then a regulated local off-ramp moves it to a bank account or a spend. Today's hackathon build is not that.
            It settles testnet CKB on a hosted worker node, and nothing in it reaches a bank.
          </p>

          <h3>First pilot target and onboarding</h3>
          <p>
            The first pilot target is independent multi-shift warehouses, staffing agencies and quick-service restaurants with 15 to 80 hourly
            staff. We picture a 15-minute onboarding:
          </p>
          <ol className="ml-5 list-decimal">
            <li>Fund one Fiber channel float.</li>
            <li>Upload an hourly roster CSV.</li>
            <li>Export the 12-column payroll CSV at the end of the week.</li>
          </ol>
          <p>We have not run that onboarding with a real employer yet.</p>

          <h3>Where we are, honestly</h3>
          <p>
            There is no signed pilot customer yet. There is no paying customer and no waitlist to show. What exists is this working demo of the
            payment engine on testnet, with the receipts on <Link to="/proof">/proof</Link>.
          </p>
        </section>

        <section id="roadmap" className="scroll-mt-24">
          <h2>Pilot roadmap</h2>
          <ol className="ml-5 list-decimal">
            <li>
              <strong>Stablecoin settlement.</strong> Settle channel payments in a stablecoin on Fiber (USDI or RUSD) so workers take zero CKB
              price risk and an hour of $18.00 pay is $18.00 when it lands.
            </li>
            <li>
              <strong>Worker-owned wallet.</strong> Workers hold their own keys in a mobile wallet (JoyID) and receive through a Fiber hosted
              liquidity service provider, so Styca never holds worker keys.
            </li>
            <li>
              <strong>Clock-in and cash out.</strong> A clock-in webhook from a point-of-sale or shift app (Square, Toast or Homebase) replaces
              the demo clock, plus a local fiat off-ramp partner so workers can move pay to a bank.
            </li>
          </ol>
          <p>
            After those three, the next steps are float alerts before a channel runs low, one agency paying many workers across client sites, and
            payroll and tax report exports.
          </p>
        </section>
      </div>
    </div>
  );
}
