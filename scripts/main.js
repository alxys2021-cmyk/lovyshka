import { world, system, ItemStack } from "@minecraft/server";

// ==================== 1. ПРИВЕТСТВИЕ ====================
world.afterEvents.playerSpawn.subscribe((eventData) => {
    if (eventData.initialSpawn) {
        eventData.player.sendMessage("§a[Система] Мод «Ледяная Ловушка» загружен!");
        eventData.player.sendMessage("§eКрафт: положи Эндер-жемчуг, Золото, Алмаз и Лазурит в инвентарь и поставь ЛЮБОЙ блок!");
        eventData.player.sendMessage("§eЛовушка — Око Эндера (3 заряда, КД 45 сек).");
    }
});

// ==================== 2. КРАФТ ПРИ ПОСТАНОВКЕ ЛЮБОГО БЛОКА ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const block = eventData.block;

    // Проверяем инвентарь на 4 ингредиента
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
        // Забираем ингредиенты
        removeItemById(inv, "minecraft:ender_pearl", 1);
        removeItemById(inv, "minecraft:gold_ingot", 1);
        removeItemById(inv, "minecraft:diamond", 1);
        removeItemById(inv, "minecraft:lapis_lazuli", 1);

        // Выдаем Око Эндера с 3 зарядами
        const trap = new ItemStack("minecraft:ender_eye", 1);
        trap.nameTag = "§bЛедяная Ловушка";
        trap.setLore([
            "§7Используй (ПКМ), чтобы заморозить врагов!",
            "§eЗаряды: 3",
            "§0crafted_ice_trap",
            "§0uses:3"
        ]);

        try {
            inv.addItem(trap);
            player.sendMessage("§a[Крафт] Успешно! Ты скрафтил «Ледяную Ловушку» (3 заряда).");
        } catch (e) {
            player.dimension.spawnItem(trap, player.location);
            player.sendMessage("§cИнвентарь полон, предмет выпал на землю.");
        }
    }
});

// ==================== 3. АКТИВАЦИЯ ЛОВУШКИ (ПКМ ОКОМ ЭНДЕРА) ====================
world.afterEvents.itemUse.subscribe((eventData) => {
    const player = eventData.source;
    const item = eventData.itemStack;

    if (!item || item.typeId !== "minecraft:ender_eye") return;

    let lore = [];
    try { lore = item.getLore() || []; } catch (e) {}

    const isCrafted = lore.some(line => line.includes("crafted_ice_trap"));
    if (!isCrafted) return; // Обычное око — игнорируем

    // Получаем заряды
    let uses = 3;
    for (const line of lore) {
        const match = line.match(/uses:(\d+)/);
        if (match) uses = parseInt(match[1]);
    }

    const inv = player.getComponent("inventory").container;
    const slot = player.selectedSlotIndex;

    // 1. Убираем 1 око из инвентаря (защита от дюпа)
    const currentItem = inv.getItem(slot);
    if (currentItem) {
        if (currentItem.amount > 1) {
            currentItem.amount -= 1;
            inv.setItem(slot, currentItem);
        } else {
            inv.setItem(slot, undefined);
        }
    }

    // 2. Проверяем КД
    const currentTime = Date.now();
    const lastUse = player.getDynamicProperty("last_ice_trap_time") || 0;
    const cooldownTime = 45 * 1000;

    if (currentTime - lastUse < cooldownTime) {
        const timeLeft = Math.ceil((cooldownTime - (currentTime - lastUse)) / 1000);
        player.sendMessage(`§c[Ловушка] Подожди ещё §e${timeLeft} сек.§c перед использованием!`);
        returnTrapToInventory(player, uses, "§bЛедяная Ловушка", inv);
        return;
    }

    if (uses <= 0) {
        player.sendMessage("§c[Ловушка] У этого предмета закончились заряды!");
        return;
    }

    // 3. ЭФФЕКТ ЗАМОРОЗКИ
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

    // Регенерация II на 30 сек активатору
    player.addEffect("regeneration", 600, { amplifier: 1 });

    world.sendMessage(`§b[Ледяная Ловушка] §e${player.name} активировал ловушку! §aЭффект сработал! §7(Заморожено: ${affected})`);
    player.sendMessage("§b[Ловушка] §aЭффект заморозки сработал! Тебе выдана Регенерация II на 30 сек.");
    player.playSound("random.orb");

    // 4. Обновляем КД и заряды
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
