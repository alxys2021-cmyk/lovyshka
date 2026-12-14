import { world, system, ItemStack } from "@minecraft/server";

// ==================== 1. ПРИВЕТСТВИЕ ====================
world.afterEvents.playerSpawn.subscribe((eventData) => {
    if (eventData.initialSpawn) {
        eventData.player.sendMessage("§a[Система] Мод «Ледяная Ловушка» загружен!");
        eventData.player.sendMessage("§eКрафт: положи в инвентарь Эндер-жемчуг, Золото, Алмаз и Лазурит, затем поставь ЛЮБОЙ блок!");
        eventData.player.sendMessage("§eУ ловушки 3 заряда, КД между использованиями — 45 секунд.");
    }
});

// ==================== 2. КРАФТ ПРИ ПОСТАНОВКЕ БЛОКА ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const block = eventData.block;

    // Если ставится голубой лед — это активация ловушки, пропускаем крафт
    if (block.typeId === "minecraft:blue_ice") return;

    const inv = player.getComponent("inventory").container;
    
    let hasPearl = false;
    let hasGold = false;
    let hasDiamond = false;
    let hasLapis = false;
    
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

        const ice = new ItemStack("minecraft:blue_ice", 1);
        ice.nameTag = "§bЛедяная Ловушка";
        ice.setLore([
            "§7Поставь на землю, чтобы заморозить врагов!",
            "§eЗаряды: 3",
            "§0crafted_ice_trap",
            "§0uses:3"
        ]);
        
        try {
            inv.addItem(ice);
            player.sendMessage("§a[Крафт] Успешно! Ты скрафтил «Ледяную Ловушку» (3 заряда).");
        } catch {
            player.dimension.spawnItem(ice, player.location);
            player.sendMessage("§cИнвентарь полон, блок выпал на землю.");
        }
    }
});

// Вспомогательная функция для удаления предметов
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

// ==================== 3. АКТИВАЦИЯ ЛОВУШКИ ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
    const player = eventData.player;
    const block = eventData.block;
    const item = player.getComponent("inventory").container.getItem(player.selectedSlotIndex);

    if (block.typeId === "minecraft:blue_ice" && item) {
        const lore = item.getLore();
        const isCrafted = lore && lore.some(line => line.includes("crafted_ice_trap"));

        if (!isCrafted) {
            player.sendMessage("§c[Ошибка] Этот голубой лёд не обладает силой ловушки! Его нужно скрафтить.");
            return;
        }

        // Проверяем КД (45 секунд)
        const currentTime = Date.now();
        const lastUse = player.getDynamicProperty("last_ice_trap_time") || 0;
        const cooldownTime = 45 * 1000; // 45 секунд

        if (currentTime - lastUse < cooldownTime) {
            const timeLeft = Math.ceil((cooldownTime - (currentTime - lastUse)) / 1000);
            player.sendMessage(`§c[Ловушка] Подожди ещё §e${timeLeft} сек.§c перед использованием!`);
            // Возвращаем блок обратно (убираем поставленный)
            block.setType("minecraft:air");
            player.dimension.spawnItem(item, player.location);
            return;
        }

        // Получаем количество зарядов из лора
        let uses = 3;
        if (lore) {
            for (const line of lore) {
                if (line.includes("uses:")) {
                    const match = line.match(/uses:(\d+)/);
                    if (match) uses = parseInt(match[1]);
                }
            }
        }

        if (uses <= 0) {
            player.sendMessage("§c[Ловушка] У этого блока закончились заряды!");
            block.setType("minecraft:air");
            return;
        }

        // Убираем блок с земли
        block.setType("minecraft:air");

        // Применяем замедление всем игрокам в радиусе 15 блоков (кроме создателя)
        const players = world.getPlayers();
        for (const p of players) {
            if (p.name === player.name) continue;
            
            const dx = p.location.x - block.location.x;
            const dy = p.location.y - block.location.y;
            const dz = p.location.z - block.location.z;
            const distance = Math.sqrt(dx*dx + dy*dy + dz*dz);

            if (distance <= 15) {
                p.addEffect("slowness", 200, { amplifier: 3 }); // Замедление IV на 10 секунд
                p.sendMessage("§c[Ловушка] Ты попал в ледяную ловушку! Замедление IV на 10 секунд.");
            }
        }

        // Уменьшаем количество зарядов
        uses -= 1;
        player.setDynamicProperty("last_ice_trap_time", currentTime);

        if (uses > 0) {
            // Создаем новый блок с обновленными зарядами
            const newIce = new ItemStack("minecraft:blue_ice", 1);
            newIce.nameTag = "§bЛедяная Ловушка";
            newIce.setLore([
                "§7Поставь на землю, чтобы заморозить врагов!",
                `§eЗаряды: ${uses}`,
                "§0crafted_ice_trap",
                `§0uses:${uses}`
            ]);

            try {
                player.getComponent("inventory").container.addItem(newIce);
                player.sendMessage(`§b[Ловушка] Активирована! Осталось зарядов: §e${uses}`);
            } catch {
                player.dimension.spawnItem(newIce, player.location);
                player.sendMessage(`§b[Ловушка] Активирована! Осталось зарядов: §e${uses} (выпал на землю)`);
            }
        } else {
            player.sendMessage("§c[Ловушка] Это было последнее использование! Ловушка разрушилась.");
        }

        world.sendMessage(`§b[Ледяная Ловушка] §e${player.name} активировал заморозку!`);
        player.playSound("random.orb");
    }
});
