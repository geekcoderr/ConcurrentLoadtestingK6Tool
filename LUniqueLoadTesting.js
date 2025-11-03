/**
 * FOR ME:
 *   k6 run LUniqueLoadtesting.js -e CONCURRENCY=10 -e DURATION=60s -e THINK_TIME=1 -e REQ_TIMEOUT=10000
 */

import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';


// =============== ENV CONFIGURATION ==========================
const CONCURRENCY = __ENV.CONCURRENCY ? parseInt(__ENV.CONCURRENCY) : 10;
const DURATION = __ENV.DURATION || '30s';
const REQ_TIMEOUT = __ENV.REQ_TIMEOUT ? parseFloat(__ENV.REQ_TIMEOUT) : 30000; // ms (reduced from 60s)
const THINK_TIME = __ENV.THINK_TIME ? parseFloat(__ENV.THINK_TIME) : 1; // seconds between requests


// =============== TARGET URLS ================================
const URLS = [
 //URLS
];




// =============== METRICS ====================================
const requests_total = new Counter('requests_total');
const requests_failed = new Counter('requests_failed');
const success_rate = new Rate('success_rate');
const request_latency = new Trend('request_latency', true);
const bytes_sent = new Counter('bytes_sent');
const bytes_received = new Counter('bytes_received');

let failureSamples = [];
const MAX_FAILURE_SAMPLES = 1000;


// =============== SCENARIOS (MULTI-URL) ======================
export const options = {
  scenarios: Object.fromEntries(
    URLS.map((url, index) => [
      `load_url_${index}`,
      {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: [
          { duration: '10s', target: CONCURRENCY }, // ramp up to target
          { duration: DURATION, target: CONCURRENCY }, // hold steady
          { duration: '10s', target: 0 } // ramp down
        ],
        exec: 'loadEachURL',
        env: { TARGET_URL: url }
      }
    ])
  ),
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<5000']
  }
};


// =============== HELPERS ====================================
function classifyError(error, response) {
  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (msg.includes('timeout')) return 'TIMEOUT';
    if (msg.includes('dns')) return 'DNS_ERROR';
    if (msg.includes('refused')) return 'CONNECTION_REFUSED';
    if (msg.includes('reset')) return 'CONNECTION_RESET';
    if (msg.includes('tls')) return 'TLS_ERROR';
    if (msg.includes('remote')) return 'REMOTE_ERROR';
    return 'NETWORK_ERROR';
  }

  if (!response) return 'NO_RESPONSE';
  const status = response.status || 0;
  if (status >= 500) return 'SERVER_ERROR';
  if (status >= 400) return 'CLIENT_ERROR';
  if (status === 0) return 'NETWORK_ERROR';
  return 'UNKNOWN_HTTP_STATUS';
}

function calculateRequestSize(url, headers) {
  const headerBytes = Object.entries(headers || {})
    .reduce((acc, [k, v]) => acc + k.length + v.length + 4, 0);
  return url.length + headerBytes + 64;
}

function formatBytes(bytes) {
  if (bytes > 1e9) return (bytes / 1e9).toFixed(2) + ' GB';
  if (bytes > 1e6) return (bytes / 1e6).toFixed(2) + ' MB';
  if (bytes > 1e3) return (bytes / 1e3).toFixed(2) + ' KB';
  return bytes + ' B';
}


// =============== MAIN TEST EXECUTION ========================
export function loadEachURL() {
  const url = __ENV.TARGET_URL;
  const headers = { 
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  };
  const requestSize = calculateRequestSize(url, headers);

  const start = Date.now();
  let response, error;

  try {
    response = http.get(url, { timeout: REQ_TIMEOUT, headers });
  } catch (err) {
    error = err;
  }

  const latency = Date.now() - start;
  const status = response ? response.status : 0;
  const isSuccess = !error && status >= 200 && status < 300;
  const errorType = classifyError(error, response);

  // Update metrics
  requests_total.add(1);
  bytes_sent.add(requestSize);
  if (response) bytes_received.add(response.body ? response.body.length : 0);
  request_latency.add(latency);
  success_rate.add(isSuccess);

  if (!isSuccess) {
    requests_failed.add(1);
    if (failureSamples.length < MAX_FAILURE_SAMPLES) {
      failureSamples.push({
        url,
        status,
        errorType,
        latency,
        message: error ? error.message : `HTTP_${status}`
      });
    }
  }

  // Realistic think time between requests
  sleep(THINK_TIME);
}


// =============== SUMMARY (Enhanced Diagnostic) ===============
export function handleSummary(data) {
  const totalRequests = data.metrics.requests_total?.values.count || 0;
  const failedRequests = data.metrics.requests_failed?.values.count || 0;
  const successRequests = totalRequests - failedRequests;
  const successRatePct = totalRequests ? ((successRequests / totalRequests) * 100).toFixed(2) : 0;

  const latency95 = data.metrics.request_latency?.values['p(95)'] || 0;
  const totalSent = data.metrics.bytes_sent?.values.count || 0;
  const totalReceived = data.metrics.bytes_received?.values.count || 0;

  const avgBytesSent = totalRequests ? (totalSent / totalRequests).toFixed(2) : 0;
  const avgBytesReceived = totalRequests ? (totalReceived / totalRequests).toFixed(2) : 0;

  const durationSec = parseFloat(DURATION.replace('s', '')) || 1;
  const throughputSent = (totalSent / durationSec / 1024).toFixed(2);
  const throughputRecv = (totalReceived / durationSec / 1024).toFixed(2);

  
  // Categorize and quantify error types
  const errorBreakdown = failureSamples.reduce((acc, f) => {
    acc[f.errorType] = (acc[f.errorType] || 0) + 1;
    return acc;
  }, {});

  const totalFails = Object.values(errorBreakdown).reduce((a, b) => a + b, 0);
  const sortedErrors = Object.entries(errorBreakdown).sort((a, b) => b[1] - a[1]);
  const uniqueErrorCount = Object.keys(errorBreakdown).length;

  
  // Evaluate performance
  let evalText;
  if (successRatePct >= 95 && latency95 < 5000) {
    evalText = "✅ PASSED — system handled load well within targets.";
  } else if (successRatePct >= 80) {
    evalText = "⚠️ PARTIAL PASS — moderate degradation or latency observed.";
  } else {
    evalText = "❌ FAILED — high failure rate or latency beyond acceptable.";
  }

  
  // Build readable report
  const textReport = `
============================================================
                ⚙️ LOAD TEST SUMMARY
============================================================

🕒 CONFIGURATION
------------------------------------------------------------
Duration:             ${DURATION}
Ramp-up/down:         10s each
Think Time:           ${THINK_TIME}s between requests
Concurrency per URL:  ${CONCURRENCY}
Total URLs Tested:    ${URLS.length}
Max Virtual Users:    ${CONCURRENCY * URLS.length}
Request Timeout:      ${REQ_TIMEOUT}ms

------------------------------------------------------------
📊 REQUEST SUMMARY
------------------------------------------------------------
Total Requests:        ${totalRequests}
Successful Requests:   ${successRequests}
Failed Requests:       ${failedRequests}
Success Rate:          ${successRatePct}%
P95 Latency:           ${latency95.toFixed(2)} ms

------------------------------------------------------------
🌐 NETWORK UTILIZATION
------------------------------------------------------------
Total Data Sent:       ${(totalSent / 1024).toFixed(2)} KB
Total Data Received:   ${(totalReceived / 1024 / 1024).toFixed(2)} MB
Average Sent/Request:  ${avgBytesSent} bytes
Average Recv/Request:  ${avgBytesReceived} bytes
Throughput (TX):       ${throughputSent} KB/sec
Throughput (RX):       ${throughputRecv} KB/sec

------------------------------------------------------------
🚨 ERROR CATEGORY SUMMARY (${uniqueErrorCount} types)
------------------------------------------------------------
${sortedErrors.length > 0
  ? sortedErrors
      .map(([k, v]) => {
        const pct = ((v / totalFails) * 100).toFixed(1);
        return `  ${k.padEnd(20)} : ${v} (${pct}%)`;
      })
      .join('\n')
  : '  ✅ All requests succeeded.'}

------------------------------------------------------------
💡 INTERPRETATION
------------------------------------------------------------
- TIMEOUT → Server or Nginx connection queue full / overloaded.
- CONNECTION_REFUSED / RESET → Server refused or terminated sockets.
- DNS_ERROR → Hostname resolution failed (infra issue).
- CLIENT_ERROR (4xx) → Request issue or invalid params.
- SERVER_ERROR (5xx) → Backend or DB bottleneck.
------------------------------------------------------------
📈 EVALUATION SUMMARY
------------------------------------------------------------
${evalText}
============================================================
`;

  const jsonReport = {
    config: { 
      DURATION, 
      CONCURRENCY, 
      THINK_TIME,
      REQ_TIMEOUT,
      urls: URLS.length 
    },
    totals: {
      totalRequests,
      failedRequests,
      successRequests,
      successRatePct,
      latency95,
      totalSent,
      totalReceived,
      avgBytesSent,
      avgBytesReceived,
      throughputSentKBps: throughputSent,
      throughputRecvKBps: throughputRecv
    },
    errors: errorBreakdown,
    evaluation: evalText
  };

  console.log(textReport);
  return {
    'summary.json': JSON.stringify(jsonReport, null, 2),
    'summary.txt': textReport
  };
}