# 《聲波鍊金術士》戰鬥手感詞彙表與 Prompt 規格（tibo.dog 技法移植）

參考 Lauren 在 tibo.dog 實作筆記中以精確遊戲設計詞彙取代模糊描述（「讓打擊更有感」）的方法，本文件定義《聲波鍊金術士》的**戰鬥手感與節拍判定標準詞彙表**與數值預算，供後續開發與 Agent Prompt 直接引用。

---

## 1. 核心三項實作規格（已落地至本專案）

### 1.1 `coyote time`（容錯視窗）
> 在判定視窗剛結束的極短尾段內仍給予玩家寬容，消除「明明按到了卻判定失敗」的挫折感，且不破壞原本的節拍精準度基準。

- **Parry Coyote Time（彈反尾段容錯）**：`85 ms` (`PARRY_COYOTE_SEC = 0.085`)
  - 觸發區間：`strikeAt < t <= strikeAt + 0.085`（敵人預告結束、傷害尚未結算前）。
  - 行為：判定為 `Coyote Parry`（浮動字樣 `⚡ 容錯彈反!`），享有與完美彈反相同的反傷、擊退、Hitstop 與 Impact Frame。
  - 實作位置：`src/hot/audio-sync.hot.ts`（`isEnemyParryOpenHot` / `stepEnemyAudioTimings`）與 `sound_alchemist.html`（`handleParryInput`）。
- **Overload Coyote Time（過載懸崖容錯）**：`65 ms` (`OVERLOAD_COYOTE_SEC = 0.065`)
  - 觸發區間：`overloadAt < releaseTime <= overloadAt + 0.065`。
  - 行為：不觸發過載啞火與 1s 耳鳴僵直，改以 `1.0x` 普通釋放結算（浮動字樣 `⚡ 容錯釋放! 險避過載`），且**不影響 Peak 視窗的對稱判定**（確保 `qa/tests/stress.spec.js` 與 `startup.spec.js` 的 `verdictMismatch = 0`）。
  - 實作位置：`sound_alchemist.html`（`releaseActiveCast`）與 `audioClock.tickCast`。

### 1.2 `hitstop`（打擊停頓幀）
> 命中關鍵打擊瞬間將空間運動與動畫暫停數幀（2–5 幀 @ 60 FPS），製造「重量感」與「貫穿感」，同時讓受擊目標微幅震動。

- **數值預算**：
  - Peak 釋放命中（一般卡）：`45 ms`（約 2.7 幀）
  - Peak 釋放命中（高費卡 `cost >= 2` 或觸發擊殺）：`65 ms`（約 3.9 幀）
  - 完美彈反 / 容錯彈反：`55 ms`（約 3.3 幀）
  - R09 打地鼠槌擊退：`50 ms`（約 3 幀）
  - Boss 擊殺 / 清波終結一擊：`85 ms`（約 5.1 幀）
- **音訊同步不變量（Audio-Sync Invariant）**：
  - `hitstopRemaining > 0` 期間僅凍結空間位移（`eDt = 0`）、粒子/光束/投射物動態，並對受擊敵人施加 `±2.5px` 微抖動（`e.hitFlashTimer > 0`）。
  - **`audioClock.tick()` 絕不因 hitstop 暫停或偏移**，避免干擾 Web Audio 時脈與後續節拍判定。

### 1.3 `impact frame`（高對比衝擊幀）
> 命中瞬間插入 1–2 幀（~32 ms）高對比剪影閃白與放射狀速度線（Anime Impact Frame），將 Peak 暴擊與完美彈反的視覺識別度拉開一個層級。

- **數值預算**：
  - 總時長：`32 ms`（2 幀 @ 60 FPS）
  - Frame 1（前 `16 ms`）：高對比深底/純白放射閃光 + 預配置 16 條放射速度線（`Float64Array` 零配置）+ 受擊敵人純白高光輪廓。
  - Frame 2（後 `16 ms`）：主題色瞬閃收斂（Peak `#fde047` 金、Parry `#22d3ee` 青、重擊/Boss `#f43f5e` 紅）。
  - 無障礙退化：偵測 `prefers-reduced-motion: reduce` 時自動將閃光不透明度降至 `0.25x` 並關閉全螢幕反白。

---

## 2. 12 詞戰鬥手感詞彙表（可直接貼入開發 Prompt）

後續調整《聲波鍊金術士》手感時，請直接用以下詞彙與毫秒預算下達指令：

| 詞彙 | 中文對照 | 在《聲波鍊金術士》的具體對應 |
|---|---|---|
| `coyote time` | 容錯視窗 | 彈反尾段 `85ms` 寬容、過載邊緣 `65ms` 救援釋放 |
| `hitstop` | 打擊停頓幀 | Peak/彈反/擊殺凍結畫面 `45–85ms`（音訊時脈不凍結） |
| `impact frame` | 高對比衝擊幀 | 命中前 `32ms`（2 幀）高對比閃白 + 放射速度線 |
| `input buffering` | 輸入預讀 | 僵直最後 `80ms` 或動畫尾段預存下一次出牌/換道指令 |
| `anticipation` | 動作預備 | 蓄力收縮環（82% Peak）與敵人攻擊前 `1.35s` 材質預告音 |
| `follow-through` | 慣性收尾 | 音爆光束殘影衰減與擊退緩停 |
| `squash & stretch` | 擠壓與拉伸 | 尖塔隨 RMS 脈動、受擊怪物的瞬時扁平回彈 |
| `screen shake` | 畫面震動 | 衰減型位移震動（Peak `0.25s`、彈反 `0.18s`、受擊 `0.24s`） |
| `hit flash` | 受擊閃白 | 敵人受擊後 `90ms` 純白高光覆蓋（`e.hitFlashTimer`） |
| `telegraphing` | 攻擊前搖預告 | 立體聲 pan + 金屬/水晶/能量材質前搖音 + 頭頂警示標記 |
| `juice / feedback layering` | 多層回饋疊加 | 同一事件同步疊加 音效 + hitstop + impact frame + 浮字 + 粒子 |
| `micro-jitter` | 微幅震顫 | Hitstop 凍結期間受擊敵人的 `±2.5px` 高頻震動 |

### 範例 Prompt 模板

```text
調整《聲波鍊金術士》的 Peak 釋放與彈反手感：
- coyote time：彈反尾段維持 85ms、過載邊緣維持 65ms（不可更動 Peak 對稱 windowSec）。
- hitstop：Peak 暴擊 45ms（高費/擊殺 65ms）、完美彈反 55ms、Boss 擊殺 85ms；僅凍結空間與特效更新，audioClock 不得暫停。
- impact frame：觸發 hitstop 的前 32ms 繪製高對比衝擊幀與 16 條預配置放射速度線，prefers-reduced-motion 降為 25% 強度。
- 所有每幀運算必須留在 src/hot/*.hot.ts 並通過 npm run lint:hot 零配置檢查。
```
