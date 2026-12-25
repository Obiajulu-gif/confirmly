"""Builds the three policy PDFs Kora asked for, on the Confirmly letterhead. Run: python docs/kora-compliance/build.py"""
import base64
import zipfile
import pathlib
import subprocess
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

CSS = """
@page{size:A4;margin:12mm 19mm 20mm;
@bottom-left{content:"Confirmly Limited \\B7  RC 9774115 \\B7  support@confirmliy.com";width:75%;font:8.5pt Cambria,serif;color:#4b5563;border-top:1.5pt solid #00bf93;padding-top:4pt;vertical-align:top;margin-top:5mm}
@bottom-right{content:"Page " counter(page) " of " counter(pages);width:25%;font:8.5pt Cambria,serif;color:#4b5563;border-top:1.5pt solid #00bf93;padding-top:4pt;vertical-align:top;margin-top:5mm}}
.page{margin:0;font-size:inherit}.page>thead>tr>td,.page>tbody>tr>td{border:0;padding:0}.page>tbody>tr{break-inside:auto}
p,li{text-align:justify}.sub{text-align:left}
.lh{text-align:center;font:9pt/1.45 Cambria,serif;color:#4b5563;border-bottom:2pt solid #00bf93;padding-bottom:6pt;margin-bottom:12pt}
.lh img{height:39pt;display:block;margin:0 auto 2pt}.lh b{color:#111827;font-size:10.5pt}
*{box-sizing:border-box}body{font:11pt/1.5 "Segoe UI",Arial,sans-serif;color:#1d2330;margin:0}
h1{font-size:22pt;line-height:1.2;margin:0 0 4pt}h2{font-size:13.5pt;margin:18pt 0 5pt;break-after:avoid}
p{margin:0 0 7pt}ul,ol{margin:0 0 8pt;padding-left:18pt}li{margin-bottom:3pt}
.sub{color:#556;margin-bottom:12pt}table{width:100%;border-collapse:collapse;margin:4pt 0 10pt;font-size:10pt}
table:not(.page){break-inside:avoid}tr{break-inside:avoid}th,td{border:1px solid #ccd2dc;padding:5pt 7pt;text-align:left;vertical-align:top}th{background:#eef3f1}
.sign{break-inside:avoid;margin-top:14pt}.line{display:inline-block;width:200pt;border-bottom:1pt solid #1d2330}.short{width:120pt}
.dirs{display:grid;grid-template-columns:1fr 1fr;gap:14pt 26pt}.sig img{max-height:38pt;max-width:120pt;display:block}.sig{display:flex;align-items:flex-end;height:40pt;border-bottom:1.2pt solid #1d2330;margin-bottom:4pt}
"""

LOGO = (HERE.parents[1] / "public" / "brand" / "confirmly-logo.png").as_uri()
LETTERHEAD = f"""<div class="lh"><img src="{LOGO}" alt="Confirmly"><b>CONFIRMLY LIMITED</b> &nbsp;|&nbsp; RC 9774115<br>
27, Oworoshoki Street, Gbagada, Lagos &nbsp;|&nbsp; +234 707 876 5804 &nbsp;|&nbsp; support@confirmliy.com</div>"""

SCOPE = """<h2>1. Who this covers</h2>
<p>Confirmly Limited provides software that lets Nigerian businesses ("merchants") take orders on WhatsApp.
Payments are processed by Kora. Confirmly works only with merchants in Nigeria and only with payments in naira.</p>
<p>These rules apply from the approval date below. <b>No merchant will be activated for Kora payments until
it has passed every check that applies to it.</b> Until a check is automated, our team carries it out by hand
and keeps a written record.</p>"""

DIRECTORS = {"Blessing Nneamaka Emejulu": "blessing", "Okoye Emmanuel Obiajulu": "emmanuel",
             "Ojoboorun Babajide Olawale": "babajide", "Maduegbunam Faith Amarachi": "faith"}
SIGNED_ON = "18th December, 2026"


def signature(who):
    """The director's signature image, taken from the signed OPay resolution."""
    with zipfile.ZipFile(HERE.parent / "Confirmly-OPay-Board-Resolution-Signed.docx") as z:
        data = base64.b64encode(z.read(f"word/media/sig-{who}.png")).decode()
    return f'<img src="data:image/png;base64,{data}" alt="">'


SIGN = """<div class="sign"><h2>{n}. Approval by the Board of Directors</h2><p>This document takes effect on the date the last director signs.
It is reviewed at least once a year, and sooner if the law, Kora's rules or our risks change.</p>
<p><b>Compliance officer:</b> Maduegbunam Faith Amarachi</p>
<p><b>For and on behalf of Confirmly Limited</b></p><div class="dirs">""" + "".join(
    f'<div><div class="sig">{signature(who)}</div><b>{d}</b><br>Director<br>Date: {SIGNED_ON}</div>' for d, who in DIRECTORS.items()
) + "</div></div>"

KYB = SCOPE + """
<h2>2. What we collect</h2>
<table><tr><th>Merchant type</th><th>Required before activation</th></tr>
<tr><td>Everyone</td><td>Business name, owner's full name, email, phone number, business address, what they sell, and a Nigerian bank account for payouts</td></tr>
<tr><td>Sole trader</td><td>Owner's NIN or BVN, and a valid government-issued ID</td></tr>
<tr><td>Registered business</td><td>CAC certificate and registration number, names of directors and of anyone who owns or controls 5% or more, and a valid ID for the owner or a director</td></tr>
<tr><td>Regulated goods</td><td>The licence or permit required to sell them, for example NAFDAC registration</td></tr></table>
<h2>3. How we check it</h2>
<ol><li><b>Identity:</b> we check the ID or CAC details against an official record or an identity service, such as Kora Identity once it is enabled for us.</li>
<li><b>Bank account:</b> a bank name enquiry returns the account name. It must match the verified owner's name (sole trader) or the CAC-registered name (registered business). If it does not match, the merchant is not activated.</li>
<li><b>Sanctions:</b> we search the merchant, owners and directors on the lists named in our AML/CFT/CPF Policy.</li>
<li><b>Store:</b> we read the business description and review product names, pictures and prices.</li>
<li><b>Test payment:</b> we confirm that a small payment reaches the right account.</li></ol>
<h2>4. Risk rating</h2>
<table><tr><th>Rating</th><th>Typical merchant</th><th>What happens</th></tr>
<tr><td>Standard</td><td>Everyday goods such as food, fashion and household items, with all checks clear</td><td>Approved by one reviewer. Details refreshed every 24 months</td></tr>
<tr><td>High</td><td>Regulated goods, unusually high prices, a politically exposed owner, or details that are hard to confirm</td><td>Extra checks, director approval, monthly review, details refreshed every 12 months</td></tr>
<tr><td>Not accepted</td><td>Anything in section 5, a sanctions match, or false documents</td><td>Refused</td></tr></table>
<p><b>Extra checks for high-risk merchants:</b> relevant licences, proof of business address, recent bank statements or
proof of where the goods come from, a call with the owner, and lower limits for at least the first 90 days.</p>
<h2>5. Businesses we do not accept</h2>
<p>Gambling, adult content, cryptocurrency, forex or investment schemes, multi-level marketing, weapons, illegal drugs,
stolen or counterfeit goods, unlicensed financial services, and anything illegal or banned by WhatsApp or Kora.</p>
<h2>6. Detecting a business that misrepresents itself</h2>
<p>We compare the stated business with the store's products, pictures and prices, the CAC record where there is one, and its
orders and customer complaints. We do this before activation, every week after it, and whenever a merchant changes its name,
owner or bank account. A merchant that does not match what it told us is paused until we have an explanation.</p>
<h2>7. Changes and records</h2>
<ul><li>A new bank account must pass the same checks before it is used.</li>
<li>For each merchant we record what was checked, the result, who checked it and the date.</li>
<li>Records are kept for at least five years after the relationship ends, with access limited to people who need them, in line with the Nigeria Data Protection Act 2023.</li></ul>
<h2>8. Refusing or ending a relationship</h2>
<p>We refuse merchants who do not complete these checks. The Risk Management Framework sets out when an active merchant is paused or removed.</p>
""" + SIGN.format(n=9)

RISK = SCOPE + """
<h2>2. How the money moves</h2>
<ol><li>The customer pays through Kora.</li><li>Kora sends the merchant's share to the merchant's own verified bank account.</li>
<li>Confirmly's platform fee stays in Confirmly's Kora balance.</li></ol>
<p>This depends on Kora enabling split payments for Confirmly. Merchants will not be activated for Kora payments before then.</p>
<h2>3. Settlement cycle</h2>
<table><tr><th>Payment method</th><th>Expected settlement</th></tr><tr><td>Bank transfer and Pay with Bank</td><td>Instant, on Kora's schedule</td></tr>
<tr><td>Card</td><td>Next business day (T+1), on Kora's schedule</td></tr></table>
<p>If a payout to a merchant fails, the money stays in Confirmly's Kora balance. We check the bank account again, then pay
the merchant through Kora. That money is recorded as owed to the merchant and is not used for anything else.</p>
<h2>4. Merchant limits</h2>
<table><tr><th>Stage</th><th>Per payment</th><th>Per day</th></tr>
<tr><td>New or high-risk (first 30 days; 90 days if high-risk)</td><td>&#8358;50,000</td><td>&#8358;150,000</td></tr>
<tr><td>Established, with no unresolved problems</td><td>&#8358;200,000</td><td>&#8358;300,000</td></tr></table>
<p>All merchants together must also stay within the limits Kora sets for Confirmly's account. A director must approve any
higher limit, in writing, after reviewing the merchant's history.</p>
<h2>5. Reserve</h2>
<ul><li>Confirmly keeps its own money in its Kora balance to cover refunds and chargebacks. The target is the higher of
<b>&#8358;100,000</b> or <b>5% of the last 30 days' Kora payments</b>.</li>
<li>The balance is checked every week. If it falls below target, we top it up and activate no new merchants until it is restored.</li>
<li>Merchants' money is never used as Confirmly's reserve.</li></ul>
<h2>6. Refunds and chargebacks</h2>
<ol><li>We ask the merchant for proof of the order and delivery on the day we receive a chargeback.</li>
<li>We reply to Kora before its deadline with the order, payment and delivery records.</li>
<li>If the customer is owed money, it is paid from Confirmly's Kora balance.</li>
<li>We recover the amount, and any related penalty the merchant caused, from the merchant under our merchant terms. If it is not repaid within 7 days, the store is paused.</li></ol>
<h2>7. If a merchant fails or disappears</h2>
<p>We pause the store, stop new payment links, contact customers with paid but undelivered orders, and deal with refunds and
chargebacks from our reserve. We then seek to recover the loss from the merchant. We tell Kora where fraud is suspected.</p>
<h2>8. Monitoring</h2>
<ul><li><b>Every business day:</b> payments per merchant, failed payouts, amounts that do not match the order, and spikes.</li>
<li><b>Every week:</b> new and changed products, refunds, complaints, and the reserve.</li>
<li><b>A spike</b> is a day above three times the merchant's average for the last 30 days and above &#8358;100,000. New merchants without 30 days of history are reviewed when they reach 80% of their daily limit.</li>
<li>When a spike is found, we ask the merchant for an explanation and proof. If it is not satisfactory, or fraud is suspected, the store is paused.</li></ul>
<h2>9. When a merchant is paused or removed</h2>
<table><tr><th>Trigger</th><th>Action</th></tr>
<tr><td>Confirmed fraud, false documents, a sanctions match, or prohibited goods</td><td>Removed immediately</td></tr>
<tr><td>Chargebacks above 1% of payments in a calendar month, with at least three chargebacks</td><td>Paused and reviewed; removed if not fixed within 30 days</td></tr>
<tr><td>Three confirmed customer complaints of non-delivery or false description within 30 days</td><td>Paused and reviewed</td></tr>
<tr><td>Requested documents not provided within 5 business days</td><td>Paused; removed after 30 days</td></tr></table>
<p>The reason, evidence, decision and date are recorded for every case.</p>
""" + SIGN.format(n=10)

AML = SCOPE + """
<h2>2. Our commitment</h2>
<p>Confirmly will not knowingly help anyone launder money, fund terrorism or fund the spread of weapons of mass destruction
(proliferation). This policy is based on the Money Laundering (Prevention and Prohibition) Act 2022, the Terrorism
(Prevention and Prohibition) Act 2022, and the requirements of our payment providers.</p>
<h2>3. Who is responsible</h2>
<ul><li><b>The directors</b> approve this policy and provide the people and tools it needs.</li>
<li><b>The compliance officer</b>, named below, runs the checks, decides on alerts, keeps records and is the contact for Kora and the authorities.</li>
<li><b>Everyone at Confirmly</b> must report anything suspicious to the compliance officer on the same day.</li></ul>
<h2>4. Main risks</h2>
<table><tr><th>Risk</th><th>How we reduce it</th></tr>
<tr><td>A fake business takes payments</td><td>Identity, CAC, bank name and store checks before activation</td></tr>
<tr><td>Payments for goods that do not exist</td><td>Low starting limits, store reviews and complaint checks</td></tr>
<tr><td>Money sent to someone else's account</td><td>The bank account name must match the verified merchant</td></tr>
<tr><td>Large sums split into small payments</td><td>Daily review of payments per merchant and repeated customers</td></tr></table>
<h2>5. Customer due diligence</h2>
<p>Every merchant goes through our KYB Framework. High-risk merchants, and those with a politically exposed owner or director,
need extra checks and a director's approval. We do not accept anonymous merchants or those we cannot identify.</p>
<h2>6. Sanctions screening</h2>
<p>Before activation, and at least every three months after it, we search Confirmly, each merchant, its owners and its directors on:</p>
<ul><li>the Nigeria Sanctions List</li><li>the UN Security Council Consolidated List</li><li>the US OFAC lists</li>
<li>the EU Consolidated List</li><li>the UK Sanctions List</li></ul>
<p>A possible match is paused while the compliance officer reviews it. A confirmed match is refused or stopped, and reported to Kora and the authorities as the law requires.</p>
<h2>7. Warning signs</h2>
<ul><li>Sales that do not fit the merchant's products or prices</li><li>Sudden spikes, or many payments just below a limit</li>
<li>The same customer paying again and again for no clear reason</li><li>Payments followed quickly by refund requests</li>
<li>Reluctance to give documents, or frequent changes of bank account</li><li>Several stores sharing one bank account or owner without explanation</li></ul>
<h2>8. Reporting suspicious activity</h2>
<ol><li>Staff tell the compliance officer the same day.</li><li>The compliance officer reviews the facts and pauses the merchant if needed.</li>
<li>Suspicious activity is reported to Kora without delay. Where the law requires Confirmly to report, the compliance officer files a Suspicious Transaction Report with the Nigerian Financial Intelligence Unit (NFIU) within 24 hours.</li>
<li>Nobody may tell the merchant or customer that a report has been made.</li></ol>
<h2>9. Records, training and review</h2>
<ul><li>Identity, payment and investigation records are kept for at least five years after the relationship or transaction ends.</li>
<li>Everyone handling merchants or payments is trained before starting and once a year after that.</li>
<li>Someone who does not run these checks reviews the programme once a year. The first review is due within 12 months of approval.</li></ul>
""" + SIGN.format(n=10)

DOCS = [
    ("Confirmly-KYB-Framework", "Know Your Business (KYB) Framework", "How Confirmly checks merchants before and after they take payments", KYB),
    ("Confirmly-Risk-Management-Framework", "Risk Management Framework", "Reserves, settlement, merchant limits, chargebacks and merchant failure", RISK),
    ("Confirmly-AML-CFT-CPF-Policy", "AML/CFT/CPF Policy", "Preventing money laundering, terrorist financing and proliferation financing", AML),
]

with tempfile.TemporaryDirectory() as tmp:
    for name, title, sub, body in DOCS:
        src = pathlib.Path(tmp) / f"{name}.html"
        src.write_text(
            f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{title} - Confirmly Limited</title>'
            f'<style>{CSS}</style></head><body><table class="page"><thead><tr><td>{LETTERHEAD}</td></tr></thead><tbody><tr><td>'
            f'<h1>{title}</h1><p class="sub">{sub}.</p>{body}</td></tr></tbody></table></body></html>',
            encoding="utf-8",
        )
        out = HERE / f"{name}.pdf"
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={out}", src.as_uri()],
            check=True, capture_output=True,
        )
        print(out.name, out.stat().st_size)
