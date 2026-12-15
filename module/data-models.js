const {
  ArrayField,
  BooleanField,
  NumberField,
  SchemaField,
  StringField
} = foundry.data.fields;

const LOCATION_KEYS = [
  "head", "centerTorso", "leftTorso", "rightTorso",
  "leftArm", "rightArm", "leftLeg", "rightLeg"
];

function location(initial) {
  return new StringField({
    required: true,
    nullable: false,
    blank: false,
    initial,
    choices: LOCATION_KEYS
  });
}

function slotList() {
  return new ArrayField(new SchemaField({
    name: text(),
    kind: text("empty"),
    mount: text(),
    hittable: flag(false),
    destroyed: flag(false),
    dissipation: integer(0, { min: 0 })
  }));
}

function coerceLocation(source, fallback) {
  if (!LOCATION_KEYS.includes(source.location)) source.location = fallback;
}

function integer(initial = 0, options = {}) {
  return new NumberField({
    required: true,
    nullable: false,
    integer: true,
    initial,
    ...options
  });
}

function text(initial = "", options = {}) {
  return new StringField({
    required: true,
    nullable: false,
    blank: true,
    initial,
    ...options
  });
}

function flag(initial = false) {
  return new BooleanField({
    required: true,
    nullable: false,
    initial
  });
}

function armorLocation(front, rear = null) {
  const schema = {
    front: integer(front, { min: 0 }),
    maxFront: integer(front, { min: 0 })
  };
  if (rear !== null) {
    schema.rear = integer(rear, { min: 0 });
    schema.maxRear = integer(rear, { min: 0 });
  }
  return new SchemaField(schema);
}

function structureLocation(value) {
  return new SchemaField({
    value: integer(value, { min: 0 }),
    max: integer(value, { min: 0 })
  });
}

function assertNotAboveMaximum(value, maximum, label) {
  if (value > maximum) {
    throw new Error(`${label} cannot exceed its maximum (${value} > ${maximum}).`);
  }
}

function clampLegacyCurrentValues(source) {
  for (const armor of Object.values(source.armor ?? {})) {
    if (Number.isFinite(armor.front) && Number.isFinite(armor.maxFront)) {
      armor.front = Math.min(armor.front, armor.maxFront);
    }
    if (Number.isFinite(armor.rear) && Number.isFinite(armor.maxRear)) {
      armor.rear = Math.min(armor.rear, armor.maxRear);
    }
  }

  for (const structure of Object.values(source.structure ?? {})) {
    if (Number.isFinite(structure.value) && Number.isFinite(structure.max)) {
      structure.value = Math.min(structure.value, structure.max);
    }
  }
}

export class MechDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      schemaVersion: integer(5, { min: 1 }),
      pilot: new SchemaField({
        name: text(),
        gunnery: integer(4, { min: 0 }),
        piloting: integer(5, { min: 0 }),
        hits: integer(0, { min: 0, max: 6 }),
        conscious: flag(true)
      }),
      mech: new SchemaField({
        chassis: text("Training Chassis"),
        variant: text("TST-0"),
        tonnage: integer(50, { min: 20, max: 100 }),
        bv: integer(0, { min: 0 }),
        role: text("Test Unit"),
        techBase: text("Inner Sphere"),
        engine: text(),
        gyro: text("Standard Gyro"),
        cockpit: text("Standard Cockpit"),
        structureType: text(),
        armorType: text()
      }),
      movement: new SchemaField({
        walk: integer(5, { min: 0 }),
        run: integer(8, { min: 0 }),
        jump: integer(0, { min: 0 }),
        mode: new StringField({
          required: true,
          nullable: false,
          blank: false,
          initial: "stand",
          choices: ["stand", "walk", "run", "jump"]
        }),
        hexesMoved: integer(0, { min: 0 }),
        mpSpent: integer(0, { min: 0 }),
        attackerModifier: integer(0),
        targetModifier: integer(0),
        heatGenerated: integer(0, { min: 0 }),
        terrain: new SchemaField({
          roughHexes: integer(0, { min: 0 }),
          lightWoodsHexes: integer(0, { min: 0 }),
          heavyWoodsHexes: integer(0, { min: 0 }),
          rubbleHexes: integer(0, { min: 0 }),
          waterDepth1Hexes: integer(0, { min: 0 }),
          waterDepth2Hexes: integer(0, { min: 0 }),
          waterDepth3PlusHexes: integer(0, { min: 0 }),
          levelChanges: integer(0, { min: 0 }),
          facingChanges: integer(0, { min: 0 }),
          terrainCost: integer(0, { min: 0 }),
          requiredMp: integer(0, { min: 0 }),
          pilotingChecks: integer(0, { min: 0 })
        })
      }),
      heat: new SchemaField({
        // Heat level carried from the last Heat Phase (drives the heat scale).
        current: integer(0, { min: 0 }),
        sinks: integer(10, { min: 0 }),
        sinkCount: integer(10, { min: 0 }),
        doubleSinks: flag(false),
        // Generated this turn, applied in the Heat Phase.
        weapons: integer(0, { min: 0 }),
        // External heat or cooling this turn (e.g. -2 standing in water).
        other: integer(0),
        overflow: integer(0, { min: 0 }),
        shutdown: flag(false)
      }),
      armor: new SchemaField({
        head: armorLocation(9),
        centerTorso: armorLocation(20, 6),
        leftTorso: armorLocation(16, 5),
        rightTorso: armorLocation(16, 5),
        leftArm: armorLocation(12),
        rightArm: armorLocation(12),
        leftLeg: armorLocation(16),
        rightLeg: armorLocation(16)
      }),
      structure: new SchemaField({
        head: structureLocation(3),
        centerTorso: structureLocation(16),
        leftTorso: structureLocation(12),
        rightTorso: structureLocation(12),
        leftArm: structureLocation(8),
        rightArm: structureLocation(8),
        leftLeg: structureLocation(12),
        rightLeg: structureLocation(12)
      }),
      // Critical hits taken per location (slot resolution comes with MTF import).
      crits: new SchemaField(Object.fromEntries(LOCATION_KEYS.map(key => [key, integer(0, { min: 0 })]))),
      // Critical slot table (filled by MTF import; empty for hand-built 'Mechs).
      slots: new SchemaField(Object.fromEntries(LOCATION_KEYS.map(key => [key, slotList()]))),
      status: new SchemaField({
        prone: flag(false),
        destroyed: flag(false)
      })
    };
  }

  static migrateData(source) {
    if ((source.schemaVersion ?? 0) < 1) {
      clampLegacyCurrentValues(source);
      source.schemaVersion = 1;
    }

    if ((source.schemaVersion ?? 0) < 2) {
      source.movement ??= {};
      source.movement.mpSpent ??= source.movement.hexesMoved ?? 0;
      source.movement.heatGenerated ??= 0;
      source.schemaVersion = 2;
    }

    if ((source.schemaVersion ?? 0) < 3) {
      source.movement ??= {};
      source.movement.terrain ??= {};
      for (const field of [
        "roughHexes",
        "lightWoodsHexes",
        "heavyWoodsHexes",
        "rubbleHexes",
        "waterDepth1Hexes",
        "waterDepth2Hexes",
        "waterDepth3PlusHexes",
        "levelChanges",
        "facingChanges",
        "terrainCost",
        "requiredMp",
        "pilotingChecks"
      ]) source.movement.terrain[field] ??= 0;
      source.schemaVersion = 3;
    }

    if ((source.schemaVersion ?? 0) < 4) {
      // Up to 0.3.x movement heat was added straight into the heat level.
      // Heat generated this turn is now held separately until the Heat Phase.
      const movementHeat = Number(source.movement?.heatGenerated) || 0;
      if (source.heat && Number.isFinite(Number(source.heat.current))) {
        source.heat.current = Math.max(0, Number(source.heat.current) - movementHeat);
      }
      source.schemaVersion = 4;
    }

    if ((source.schemaVersion ?? 0) < 5) {
      // 0.5: slot table and construction fields; defaults fill them in.
      source.schemaVersion = 5;
    }

    return super.migrateData(source);
  }

  static validateJoint(data) {
    super.validateJoint(data);

    for (const [location, armor] of Object.entries(data.armor ?? {})) {
      assertNotAboveMaximum(armor.front, armor.maxFront, `${location} front armor`);
      if ("rear" in armor) {
        assertNotAboveMaximum(armor.rear, armor.maxRear, `${location} rear armor`);
      }
    }

    for (const [location, structure] of Object.entries(data.structure ?? {})) {
      assertNotAboveMaximum(structure.value, structure.max, `${location} internal structure`);
    }
  }
}

export class WeaponDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      weaponType: new StringField({
        required: true,
        nullable: false,
        blank: false,
        initial: "laser",
        choices: ["laser", "missile", "autocannon", "ppc", "gauss", "machinegun", "flamer", "other"]
      }),
      location: location("rightArm"),
      rearMounted: flag(false),
      damage: integer(5, { min: 0 }),
      heat: integer(3, { min: 0 }),
      minRange: integer(0, { min: 0 }),
      ammoType: text(),
      ammoPerShot: integer(0, { min: 0 }),
      shots: integer(0, { min: 0 }),
      // Cluster weapons (LRM/SRM): size > 1 rolls on the Cluster Hits Table.
      cluster: new SchemaField({
        size: integer(0, { min: 0 }),
        damagePerMissile: integer(1, { min: 0 }),
        groupSize: integer(5, { min: 1 })
      }),
      streak: flag(false),
      toHitModifier: integer(0),
      // Damage done to its own location if a critical hit destroys it (Gauss).
      explosion: integer(0, { min: 0 }),
      mountId: text(),
      firedThisTurn: flag(false),
      range: new SchemaField({
        short: integer(3, { min: 0 }),
        medium: integer(6, { min: 0 }),
        long: integer(9, { min: 0 })
      }),
      notes: text()
    };
  }

  static migrateData(source) {
    coerceLocation(source, "rightArm");
    return super.migrateData(source);
  }

  static validateJoint(data) {
    super.validateJoint(data);

    const { short, medium, long } = data.range;
    if (short > medium || medium > long) {
      throw new Error("Weapon ranges must be ordered from short to medium to long.");
    }
  }
}

export class EquipmentDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      location: location("centerTorso"),
      slots: integer(1, { min: 0 }),
      mountId: text(),
      notes: text()
    };
  }

  static migrateData(source) {
    coerceLocation(source, "centerTorso");
    return super.migrateData(source);
  }
}

export class AmmoDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ammoType: text("AC/5"),
      location: location("leftTorso"),
      shots: integer(20, { min: 0 }),
      maxShots: integer(20, { min: 0 }),
      damagePerShot: integer(5, { min: 0 }),
      mountId: text(),
      notes: text()
    };
  }

  static migrateData(source) {
    coerceLocation(source, "leftTorso");
    return super.migrateData(source);
  }

  static validateJoint(data) {
    super.validateJoint(data);
    assertNotAboveMaximum(data.shots, data.maxShots, "Ammunition shots");
  }
}
