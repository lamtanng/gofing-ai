# Handover — Task 1: Khung monorepo + hợp đồng chung

**Trạng thái:** ✅ Xong · **Nhánh:** `feat/prototype` · **Commits:** `89ecbf2..` (6 commit, xem dưới)

## Mục tiêu
Dựng monorepo npm workspaces và định nghĩa **mọi kiểu dữ liệu đi qua ranh giới module** (zod + TS) trong `shared/src/contracts`. Các task sau chỉ phụ thuộc vào đây, không phụ thuộc lẫn nhau.

## File đã tạo
| File | Vai trò |
|---|---|
| `package.json` | Root, `type: module`, workspaces `shared`, `server`; scripts `test` (vitest run), `typecheck` |
| `tsconfig.base.json` | strict, `moduleResolution: Bundler`, `noEmit`, types `node` + `vitest/globals` |
| `vitest.config.ts` | `globals: true`, chạy `shared/src/**/*.test.ts` và `server/src/**/*.test.ts` |
| `shared/package.json` | `@gofind/shared`, exports `./contracts` → `src/contracts/index.ts`, `./normalize/*` → `src/normalize/*.ts`; dep `zod@^3.25` (cài 3.25.76) |
| `server/package.json` | `@gofind/server`, deps `@gofind/shared`, `zod` |
| `shared/src/contracts/listing.ts` | `ListingSchema`, `PlaceSchema`, `PetPolicySchema`, `Role`, `Viewer`, `BudgetStatus`, `ListingView` |
| `shared/src/contracts/brief.ts` | `BRIEF_KEYS`, `BriefKeySchema`, `BriefKey`, `CriterionStatus`, `PetWish`, `BriefCriterion`, `Brief`, `BriefPatchItem` |
| `shared/src/contracts/nlu.ts` | `INTENTS`, `NluOutputSchema`, `ComposerCard`, `ComposerInput`, `ComposerOutputSchema` |
| `shared/src/contracts/plan.ts` | `SubtaskStatus`, `Budget`, `Subtask`, `Plan` |
| `shared/src/contracts/confirm.ts` | `ActionType`, `RiskTier`, `ACTION_RISK`, `ConfirmationCard`, `ExecuteFailure` |
| `shared/src/contracts/llm.ts` | `UsageSourceSchema`, `CallSchema`, `LlmCallRecord`, `ExportLogSchema`, `ExportLog` |
| `shared/src/contracts/api.ts` | `ChatRequest`, `QuestionOption`, `AssistantBlock`, `ChatResponse` |
| `shared/src/contracts/index.ts` | barrel re-export |

## Cách dùng
```ts
import { ListingSchema, type Brief, type Plan } from '@gofind/shared/contracts';
```

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run shared/src/contracts` | **3 files, 11 tests passed** |
| `npm run typecheck` | sạch |

Các test đáng chú ý:
- `listing.test.ts`: chấp nhận đúng ví dụ dữ liệu của đề; từ chối `pet_policy` lạ và tin thiếu `contact`.
- `nlu.test.ts`: từ chối intent lạ và từ chối `patch` có key ngoài Brief (vd. `phone`); composer có giới hạn 600/400 ký tự.
- `llm.test.ts`: chấp nhận đúng ví dụ nhật ký của đề; cho phép thêm trường; từ chối call thiếu `cached_input_tokens`.

## Lệch so với plan (rulings)
1. Tách `contracts.test.ts` thành 3 file (`listing`, `nlu`, `llm`) để commit được theo từng module, đúng yêu cầu của user.
2. Workspaces hiện chỉ có `shared` và `server`, vì npm báo lỗi khi thư mục workspace chưa tồn tại. **Task 19 phải thêm `web`.**
3. Script `typecheck` hiện chỉ chạy `tsc -p shared`, vì server chưa có file nguồn. **Task 4 phải đổi lại thành `tsc -p shared && tsc -p server`.**
4. Trường `plan` trong `ExportLogSchema` có kiểu `record | null`, để task không có plan vẫn hợp lệ.

## Hạn chế / lưu ý
- Ở npm 11, postinstall của `esbuild` bị chính sách `install-scripts` chặn. `tsx` vẫn chạy được (đã kiểm tra `npx tsx -e`). Nếu Docker build gặp lỗi esbuild thì xử lý ở Task 22.
- `ListingView` và `ConfirmationCard.params` cố ý để kiểu lỏng (`Record<string, any>`). Phần validate tham số theo từng action nằm trong `actionGate` ở Task 5.

## Task sau cần biết
- **Task 2–3** đặt code ở `shared/src/normalize/money.ts` và `date.ts`, import từ `@gofind/shared/normalize/money`.
- **Task 4** là module server đầu tiên. Nhớ cập nhật script `typecheck` (ruling 3).
- Thêm field vào hợp đồng thì sửa ở `shared/src/contracts/*` rồi chạy lại `npm test`. Không tạo bản sao kiểu dữ liệu ở nơi khác.
