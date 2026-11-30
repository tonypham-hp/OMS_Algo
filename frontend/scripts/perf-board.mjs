// Benchmark Bảng giá (Đợt 11A) trên bản build production có bật chế độ tải (VITE_ENABLE_STRESS=1):
// 2.000 mã giả × 10 cập nhật/giây trong Web Worker, đo PerformanceObserver('longtask') 60 giây.
// Build xong chạy e2e/perf-board.spec.ts với PW_PREVIEW=1 (vite preview, cổng 4173).
// Kết quả: docs/perf/perf-board.json (chép bảng số vào docs/quality-report.md). Bản build thường (npm run build) không có
// chế độ tải; chạy lại `npm run build` sau khi đo nếu cần bản build sạch trong dist/.
import { spawnSync } from 'node:child_process'

const run = (command, env = {}) => {
  const result = spawnSync(command, { stdio: 'inherit', shell: true, env: { ...process.env, ...env } })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('npx tsc -b && npx vite build', { VITE_ENABLE_STRESS: '1' })
run('npx playwright test e2e/perf-board.spec.ts --project=desktop-1440', { PW_PREVIEW: '1' })
