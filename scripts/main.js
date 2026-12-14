import { world, system, ItemStack } from "@minecraft/server";

const pendingTrapPlacements = new Map();

// ==================== 1. ПРИВЕТСТВИЕ ====================
world.afterEvents.playerSpawn.subscribe((eventData) => {
    if (eventData.initialSpawn) {
        eventData.player.sendMessage("§a[Система] Мод «Ледяная Ловушка» загружен!");
        eventData.player.sendMessage("§eКрафт: положи в инвентарь Эндер-жемчуг, Золото, Алмаз и Лазурит, затем поставь ЛЮБОЙ блок!");
        eventData.player.sendMessage("§eЛовушка — это Око Эндера с 3 зарядами. КД — 45 секунд.");
    }
});

// ==================== 2. ЗАПОМИНАЕМ ПРЕДМЕТ ДО ПОСТАНОВКИ ====================
world.beforeEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const item = eventData.itemStack;

    if (!item) return;

    if (item.typeId === "minecraft:ender_eye") {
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
            pendingTrapPlacements.set(player.id, {
                beforeAmount: item.amount,
                uses: uses,
                nameTag: item.nameTag
            });
        }
    }
});

// ==================== 3. ПОСТАНОВКА БЛОКА (КРАФТ) ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const block = eventData.block;

    if (block.typeId !== "minecraft:ender_eye") {
        tryCraftTrap(player);
    }
});

// ==================== 4. АКТИВАЦИЯ ЛОВУШКИ ====================
world.afterEvents.itemUse.subscribe((eventData) => {
    const player = eventData.source;
    const item = eventData.itemStack;

    if (!item || item.typeId !== "minecraft:ender_eye") return;

    let lore = [];
    try { lore = item.getLore() || []; } catch (e) {}

    const isCrafted = lore.some(line => line.includes("crafted_ice_trap"));
    if (!isCrafted) return;

    let uses = 3;
    for (const line of lore) {
        const match = line.match(/uses:(\d+)/);
        if (match) uses = parseInt(match[1]);
    }

    const inv = player.getComponent("inventory").container;
    const slot = player.selectedSlotIndex;

    // 1. Убираем 1 око из инвентаря
    const currentItem = inv.getItem(slot);
    const currentAmount = currentItem ? currentItem.amount : 0;
    if (currentAmount > 1) {
        currentItem.amount -= 1;
        inv.setItem(slot, currentItem);
    } else {
        inv.setItem(slot, undefined);
    }

    // 2. Проверяем КД
    const currentTime = Date.now();
    const lastUse = player.getDynamicProperty("last_ice_trap_time") || 0;
    const cooldownTime = 45 * 1000;

    if (currentTime - lastUse < cooldownTime) {
        const timeLeft = Math.ceil((cooldownTime - (currentTime - lastUse)) / 1000);
        player.sendMessage(`§c[Ловушка] Подожди ещё §e${timeLeft} сек.§c перед использованием!`);
        returnTrapToInventory(player, uses, item.nameTag, inv);
        return;
    }

    // 3. Проверяем заряды
    if (uses <= 0) {
        player.sendMessage("§c[Ловушка] У этого предмета закончились заряды!");
        return;
    }

    // 4. СРАБАТЫВАЕТ ЭФФЕКТ ЗАМОРОЗКИ
    const loc = player.location;
    let affected = 0;

    for (const p of world.getPlayers()) {
        if (p.id === player.id) continue;
        const dx = p.location.x - loc.x;
        const dy = p.location.y - loc.y;
        const dz = p.location.z - loc.z;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if (distance <= 15) {
            p.addEffect("slowness", 200, { amplifier: 3 });
            p.sendMessage("§c[Ловушка] Ты попал в ледяную ловушку! Замедление IV на 10 секунд.");
            affected++;
        }
    }

    // === ЭФФЕКТ РЕГЕНЕРАЦИИ ДЛЯ АКТИВАТОРА (30 СЕКУНД) ===
    player.addEffect("regeneration", 600, { amplifier: 1 }); // Регенерация II на 30 сек

    world.sendMessage(`§b[Ледяная Ловушка] §e${player.name} активировал ловушку! §aЭффект сработал! §7(Заморожено: ${affected})`);
    player.sendMessage("§b[Ловушка] §aЭффект заморозки успешно сработал! Тебе выдана Регенерация II на 30 сек.");
    player.playSound("random.orb");

    // 5. Обновляем КД и заряды
    player.setDynamicProperty("last_ice_trap_time", currentTime);
    const newUses = uses - 1;

    if (newUses > 0) {
        returnTrapToInventory(player, newUses, "§bЛедяная Ловушка", inv);
        player.sendMessage(`§b[Ловушка] Осталось зарядов: §e${newUses}`);
    } else {
        player.sendMessage("§c[Ловушка] Это было последнее использование! Ловушка исчезла.");
    }
});

// ==================== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ====================

function returnTrapToInventory(player, uses, nameTag, inv) {
    const trap = new ItemStack("minecraft:ender_eye", 1);
    trap.nameTag = nameTag || "§bЛедяная Ловушка";
    trap.setLore([
        "§7Используй (ПКМ), чтобы заморозить врагов!",
        `§eЗаряды: ${uses}`,
        "§0crafted_ice_trap",
        `§0uses:${uses}`
    ]);

    try {
        inv.addItem(trap);
    } catch (e) {
        player.dimension.spawnItem(trap, player.location);
        player.sendMessage("§e[Ловушка] Инвентарь полон, предмет выпал на землю.");
    }
}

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
