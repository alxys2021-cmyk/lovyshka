import { world, system, ItemStack } from "@minecraft/server";

// Хранилище для перехвата предмета ДО постановки блока
const pendingTrapPlacements = new Map();

// ==================== 1. ПРИВЕТСТВИЕ ====================
world.afterEvents.playerSpawn.subscribe((eventData) => {
    if (eventData.initialSpawn) {
        eventData.player.sendMessage("§a[Система] Мод «Ледяная Ловушка» загружен!");
        eventData.player.sendMessage("§eКрафт: положи в инвентарь Эндер-жемчуг, Золото, Алмаз и Лазурит, затем поставь ЛЮБОЙ блок!");
        eventData.player.sendMessage("§eУ ловушки 3 заряда, КД — 45 секунд.");
    }
});

// ==================== 2. ЗАПОМИНАЕМ ПРЕДМЕТ ДО ПОСТАНОВКИ ====================
world.beforeEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const item = eventData.itemStack;

    if (!item) return;

    // Если игрок ставит голубой лед
    if (item.typeId === "minecraft:blue_ice") {
        let lore = [];
        try {
            lore = item.getLore() || [];
        } catch (e) {}

        const isCrafted = lore.some(line => line.includes("crafted_ice_trap"));
        if (isCrafted) {
            let uses = 3;
            for (const line of lore) {
                const match = line.match(/uses:(\d+)/);
                if (match) uses = parseInt(match[1]);
            }
            // Сохраняем данные предмета до того, как игра его заберет
            pendingTrapPlacements.set(player.id, {
                beforeAmount: item.amount,
                uses: uses,
                nameTag: item.nameTag
            });
        }
    }
});

// ==================== 3. ПОСТАНОВКА БЛОКА (КРАФТ И ЛОВУШКА) ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const block = eventData.block;

    // --- ЧАСТЬ А: КРАФТ (если поставлен НЕ голубой лед) ---
    if (block.typeId !== "minecraft:blue_ice") {
        tryCraftTrap(player);
        return;
    }

    // --- ЧАСТЬ Б: АКТИВАЦИЯ ЛОВУШКИ (если поставлен голубой лед) ---
    if (block.typeId === "minecraft:blue_ice") {
        const pending = pendingTrapPlacements.get(player.id);
        pendingTrapPlacements.delete(player.id);

        // Если это обычный голубой лед (не крафченный) — ничего не делаем
        if (!pending) return;

        // 1. Убираем поставленный блок с земли
        block.setType("minecraft:air");

        // 2. Убираем 1 предмет из инвентаря (защита от дюпа в креативе)
        const inv = player.getComponent("inventory").container;
        const slot = player.selectedSlotIndex;
        const currentItem = inv.getItem(slot);
        const currentAmount = currentItem ? currentItem.amount : 0;

        // Если игра не забрала предмет (креатив) или забрала меньше — убираем вручную
        if (currentAmount >= pending.beforeAmount && currentAmount > 0) {
            if (currentAmount > 1) {
                currentItem.amount -= 1;
                inv.setItem(slot, currentItem);
            } else {
                inv.setItem(slot, undefined);
            }
        }

        // 3. Проверяем КД (45 секунд)
        const currentTime = Date.now();
        const lastUse = player.getDynamicProperty("last_ice_trap_time") || 0;
        const cooldownTime = 45 * 1000;

        if (currentTime - lastUse < cooldownTime) {
            const timeLeft = Math.ceil((cooldownTime - (currentTime - lastUse)) / 1000);
            player.sendMessage(`§c[Ловушка] Подожди ещё §e${timeLeft} сек.§c перед использованием!`);
            // Возвращаем точно такой же блок (без изменений)
            returnTrapToInventory(player, pending.uses, pending.nameTag, inv);
            return;
        }

        // 4. Проверяем заряды
        if (pending.uses <= 0) {
            player.sendMessage("§c[Ловушка] У этого блока закончились заряды!");
            return;
        }

        // 5. СРАБАТЫВАЕТ ЭФФЕКТ
        const loc = block.location;
        let affected = 0;

        for (const p of world.getPlayers()) {
            if (p.id === player.id) continue; // Не замораживаем себя

            const dx = p.location.x - loc.x;
            const dy = p.location.y - loc.y;
            const dz = p.location.z - loc.z;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

            if (distance <= 15) {
                p.addEffect("slowness", 200, { amplifier: 3 }); // Замедление IV на 10 сек
                p.sendMessage("§c[Ловушка] Ты попал в ледяную ловушку! Замедление IV на 10 секунд.");
                affected++;
            }
        }

        // Сообщение в чат, что эффект сработал
        world.sendMessage(`§b[Ледяная Ловушка] §e${player.name} активировал ловушку! §aЭффект сработал! §7(Заморожено игроков: ${affected})`);
        player.sendMessage("§b[Ловушка] §aЭффект заморозки успешно сработал!");
        player.playSound("random.orb");

        // 6. Обновляем КД и заряды
        player.setDynamicProperty("last_ice_trap_time", currentTime);
        const newUses = pending.uses - 1;

        if (newUses > 0) {
            returnTrapToInventory(player, newUses, "§bЛедяная Ловушка", inv);
            player.sendMessage(`§b[Ловушка] Осталось зарядов: §e${newUses}`);
        } else {
            player.sendMessage("§c[Ловушка] Это было последнее использование! Ловушка исчезла.");
        }
    }
});

// ==================== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ====================

// Выдача ловушки в инвентарь
function returnTrapToInventory(player, uses, nameTag, inv) {
    const trap = new ItemStack("minecraft:blue_ice", 1);
    trap.nameTag = nameTag || "§bЛедяная Ловушка";
    trap.setLore([
        "§7Поставь на землю, чтобы заморозить врагов!",
        `§eЗаряды: ${uses}`,
        "§0crafted_ice_trap",
        `§0uses:${uses}`
    ]);

    try {
        inv.addItem(trap);
    } catch (e) {
        player.dimension.spawnItem(trap, player.location);
        player.sendMessage("§e[Ловушка] Инвентарь полон, блок выпал на землю.");
    }
}

// Крафт ловушки
function tryCraftTrap(player) {
    const inv = player.getComponent("inventory").container;
    let hasPearl = false, hasGold = false, hasDiamond = false, hasLapis = false;

    for (let i = 0; i < inv.size; i++) {
        const item = inv.getItem(i);
        if (!item) continue;
        if (item.typeId === "minecraft:ender_pearl") hasPearl = true;
        if (item.typeId === "minecraft:gold_ingot") hasGold = true;
        if (item.typeId === "minecraft:diamond") hasDiamond = true;
        if (item.typeId === "minecraft:lapis_lazuli") hasLapis = true;
    }

    if (hasPearl && hasGold && hasDiamond && hasLapis) {
        removeItemById(inv, "minecraft:ender_pearl", 1);
        removeItemById(inv, "minecraft:gold_ingot", 1);
        removeItemById(inv, "minecraft:diamond", 1);
        removeItemById(inv, "minecraft:lapis_lazuli", 1);

        returnTrapToInventory(player, 3, "§bЛедяная Ловушка", inv);
        player.sendMessage("§a[Крафт] Успешно! Ты скрафтил «Ледяную Ловушку» (3 заряда).");
    }
}

// Удаление предмета по ID
function removeItemById(inventory, typeId, amount) {
    for (let i = 0; i < inventory.size; i++) {
        const item = inventory.getItem(i);
        if (item && item.typeId === typeId) {
            if (item.amount > amount) {
                item.amount -= amount;
                inventory.setItem(i, item);
            } else {
                inventory.setItem(i, undefined);
            }
            return;
        }
    }
}
