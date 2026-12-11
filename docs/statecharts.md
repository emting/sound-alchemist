# 《聲波鍊金術士》使用者視角狀態機與邊界路徑稽核（Mermaid Statechart）

本文件以**玩家操作與聽覺體驗（User Perspective）**繪製《聲波鍊金術士》的核心狀態機，用於在實作前先於邏輯層找出卡死（Deadlock）、狀態殘留（Stale UI/State）與漏判（Missed Judgment）的邊界路徑。

---

## 1. 對局與波次生命週期（Session & Wave Lifecycle）

```mermaid
stateDiagram-v2
    [*] --> StartOverlay : 頁面載入 (awaitingStart=true)

    StartOverlay --> Tutorial_Step1 : 點擊「開始」(首次) 或「重看教學」
    StartOverlay --> ActiveCombat : 點擊「開始」(已完成教學)

    state "新手教學 (tutorialStep > 0)" as Tutorial {
        Tutorial_Step1 : Step 1：切換到右聲道 [3]
        Tutorial_Step2 : Step 2：蓄力出牌並在 82% Peak 釋放
        Tutorial_Step1 --> Tutorial_Step2 : chooseSelectedLane(2)
    }

    Tutorial --> ActiveCombat : 完成教學出牌 / 點擊「略過教學」\n(restoreTutorialSnapshot + cancelActiveCast + spawnInitialWave)

    ActiveCombat --> RewardModal : 清光場上敵人且非 Act 3 最終波\n(rewardPending=true, 阻擋出牌/彈反/推進回合)
    ActiveCombat --> Victory : 清光 Act 3 第 6 波 (gameOver=true)
    ActiveCombat --> Revive : HP <= 0 且持有 R06 未使用\n(回復 25% HP + 15 護盾)
    Revive --> ActiveCombat : 繼續戰鬥
    ActiveCombat --> Defeat : HP <= 0 且無法復活 (gameOver=true)

    RewardModal --> ActiveCombat : 選擇卡牌/遺物或跳過 (+35G)\n(advanceToNextWave, rewardPending=false)

    Victory --> ActiveCombat : 點擊「重新開始」(restartFullGame)
    Defeat --> ActiveCombat : 點擊「重新開始」(restartFullGame)
```

---

## 2. 卡牌詠唱、節拍 Peak 判定與過載容錯（Card Cast & Beat Judgment）

```mermaid
stateDiagram-v2
    [*] --> Idle

    Idle --> InstantCast : 點擊 0s 瞬發卡 (effCharge <= 0.01)\n直接觸發 Peak 效果 + Hitstop
    InstantCast --> Idle : 棄牌與補牌完成

    Idle --> Charging : 點擊蓄力卡 (mana >= effCost, 非僵直/非結算中)\n鎖定 startAt / peakTime (82%) / windowSec / overloadAt

    state "詠唱蓄力 (state.activeCast != null)" as Charging {
        EarlyWindow : 前段蓄力 (elapsed < peakTime - windowSec)
        PeakWindow : ★ PEAK 視窗 (|elapsed - peakTime| <= windowSec)
        LateNormal : 尾段普通區 (peakTime + windowSec < elapsed <= overloadAt)
        OverloadCoyote : 過載容錯視窗 (overloadAt < elapsed <= overloadAt + 65ms)

        EarlyWindow --> PeakWindow : 進入 Peak 視窗
        PeakWindow --> LateNormal : 離開 Peak 視窗
        LateNormal --> OverloadCoyote : 跨越 overloadAt
    }

    Charging --> PeakRelease : 玩家在 PeakWindow 放開 / 按 Space\n(2.0x 暴擊 + Hitstop + Impact Frame)
    Charging --> NormalRelease : 玩家在 EarlyWindow 或 LateNormal 放開\n(1.0x 一般釋放)
    Charging --> CoyoteRelease : 玩家在 OverloadCoyote (65ms 內) 放開\n(1.0x 容錯釋放，險避過載懲罰)
    Charging --> OverloadMisfire : 超過 overloadAt + 65ms + GRACE_MS 未釋放\n(悲傷長號 + combo 歸零 + 僵直 1.0s)
    Charging --> Cancelled : 略過教學 / 切換預設牌庫 / 遊戲結束\n(cancelActiveCast 清除 cue 與 UI)

    PeakRelease --> Idle
    NormalRelease --> Idle
    CoyoteRelease --> Idle
    Cancelled --> Idle
    OverloadMisfire --> OverloadStun : stunRemaining = 1.0s
    OverloadStun --> Idle : stunRemaining 歸零
```

---

## 3. 敵人攻擊預告、彈反容錯與碰撞（Enemy Telegraph & Parry）

```mermaid
stateDiagram-v2
    [*] --> Advancing : 波次生成 (x > 0.20, attackTimer = attackMax)

    Advancing --> MalletKnockback : 抵達防線 (x <= 0.20) 且持有 R09 本波未觸發\n(彈退至 x=0.46 + 暈眩 2.0s + Hitstop)
    MalletKnockback --> Stunned

    Advancing --> CuePending : 距離攻擊 <= TELEGRAPH_LEAD (1.35s) + LOOKAHEAD\n排程材質預告音效 (cueAt)
    CuePending --> Telegraphing : audioClock.heard() >= cueAt\n(顯示弱點提示，Parry 開啟)

    state "可彈反區間 (isParryOpen = true)" as Parryable {
        CuePending
        Telegraphing
        ParryCoyote : 彈反尾段容錯視窗 (strikeAt < t <= strikeAt + 85ms)
        Telegraphing --> ParryCoyote : attackTimer 歸零 (記錄 strikeAt)
    }

    Parryable --> PerfectParry : 玩家按對應盾牌 [Q/W/E] 且 t <= strikeAt\n(反傷 + 擊退 + Hitstop + Impact Frame + R02 子彈時間)
    Parryable --> CoyoteParry : 玩家按對應盾牌 [Q/W/E] 且 strikeAt < t <= strikeAt + 85ms\n(容錯彈反！同樣反傷 + Hitstop + Impact Frame)
    ParryCoyote --> EnemyStrike : 超過 85ms 容錯仍未彈反\n(resolveEnemyStrike 扣護盾/HP，重置 attackTimer)

    PerfectParry --> Advancing : 存活 (Boss 切換弱點相位)
    CoyoteParry --> Advancing : 存活 (Boss 切換弱點相位)
    EnemyStrike --> Advancing : 玩家存活

    Advancing --> Stunned : 受到暈眩/冰封效果\n(立即 clearEnemy 清除 cuePending/strikeAt)
    Parryable --> Stunned : 受到暈眩/冰封效果\n(立即 clearEnemy 清除 cuePending/strikeAt)
    Stunned --> Advancing : stunTimer 歸零

    Advancing --> Dead : hp <= 0 (直接傷害 / DoT / 彈反 / 彈珠)
    Parryable --> Dead : hp <= 0
    Stunned --> Dead : hp <= 0
    Dead --> [*] : compactDeadEnemiesInPlace 移除並結算金幣
```

---

## 4. 邏輯層稽核發現與修復清單

透過上述使用者視角 Statechart 逐條比對 `sound_alchemist.html` 原始實作，抓出以下 **6 項真實邊界問題**並已在本分支一次修補：

| # | 邊界路徑 | 原始問題（卡死 / 錯亂 / 漏判） | 修復方式 |
|---|---|---|---|
| 1 | 詠唱中按 `[R]` 推進回合 | `btnEndTurn` 直接執行 `drawNewHand()` 卻未擋下 `activeCast`，導致放開時 `hand.splice(handIndex, 1)` 誤刪新抽手牌 | 在 `btnEndTurn` 阻擋 `activeCast` / `rewardPending` / `awaitingStart` / `tutorialStep > 0` |
| 2 | 獎勵結算 Modal 開啟中操作 | `rewardPending=true` 時仍可觸發 `initiateCardCast`、`handleParryInput`、`[R]` 推進回合 | 在輸入入口統一檢查 `state.awaitingStart \|\| state.rewardPending` |
| 3 | 教學 Step 2 詠唱中點「略過教學」或換牌組 | `restoreTutorialSnapshot()` / `buildMasterDeckFromPreset()` 清空 `activeCast` 但未呼叫 `resetReleaseButtonUI()` 與取消 `overloadCue`，導致釋放鈕卡在橘色脈動狀態 | 抽離 `cancelActiveCast()` 統一取消 `overloadCue` 並重置釋放鈕 UI，在略過教學、換預設牌庫、沙盒補牌與重開時呼叫 |
| 4 | 暈眩打斷敵人預告的 25ms 空窗 | `executeCardEffect` 施加暈眩只設 `e.telegraphing = false` 未立刻呼叫 `audioClock.clearEnemy(e)`，在下次 25ms tick 前 `cuePending` 仍殘留且可能被重複彈反 | 暈眩命中當下立即呼叫 `audioClock.clearEnemy(e)` |
| 5 | 敵人攻擊落點當幀按 Q/W/E 漏判 | `audioClock.GRACE_MS (34ms)` 延後了傷害結算，但 `isParryOpen(e, t)` 卻寫死 `if (t > strikeAt) return false`，導致壓線按鍵必吃傷 | 實作 **Parry Coyote Time (85ms)**：`isParryOpen` 允許 `t <= strikeAt + 0.085` 並在 `tickEnemies` 保留 85ms 容錯再結算攻擊 |
| 6 | 詠唱剛跨過 `overloadAt` 毫秒級落空 | 玩家在 `overloadAt` 後幾十毫秒內放開直接觸發過載啞火 + 1s 僵直 + 斷連擊，體感過於苛刻 | 實作 **Overload Coyote Time (65ms)**：在 `overloadAt` 後 65ms 內放開改判為「容錯釋放 (1.0x)」，同時維持 Peak 視窗對稱不影響 QA 精準度校驗 |
