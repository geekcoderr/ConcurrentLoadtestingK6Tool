# LUniqueLoadTesting.js — Advanced Load Testing Framework for k6

A structured and intelligent load testing script built using [k6](https://k6.io/) to benchmark APIs, evaluate system scalability, and validate backend performance under realistic load patterns.

---

## Overview

`LUniqueLoadTesting.js` enables developers and DevOps teams to simulate concurrent user traffic across multiple endpoints with detailed performance metrics and diagnostic insights.

It is suitable for:
- Backend/API performance validation
- Scalability assessment under concurrent load
- Regression testing during release cycles
- Capacity planning and optimization

---

## Key Features

- **Multi-URL Testing**  
  Supports concurrent testing of multiple API endpoints using isolated scenarios for each URL.

- **Custom Metrics Tracking**  
  Tracks total requests, failures, success rate, latency percentiles, and throughput.

- **Error Classification**  
  Automatically groups failures (timeouts, 4xx, 5xx, connection issues) for easier analysis.

- **Realistic User Simulation**  
  Includes configurable “think time” to simulate natural human request pacing.

- **Structured Reporting**  
  Generates both human-readable (`summary.txt`) and machine-readable (`summary.json`) summaries.

---

## Usage

### Prerequisites

- Install [k6](https://k6.io/docs/getting-started/installation/)
- Ensure all target URLs are reachable from the testing host

### Running the Script

```bash
k6 run LUniqueLoadTesting.js \
  -e CONCURRENCY=20 \
  -e DURATION=60s \
  -e THINK_TIME=1 \
  -e REQ_TIMEOUT=10000

