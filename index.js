"use strict";
const crypto = require("crypto");

const API_HOST = "api.switch-bot.com";
const API_PREFIX = "/v1.1";

// Copy the fields a device reported, renaming them on the way.
function pick(body, fields) {
  const out = {};
  for (const [key, source] of Object.entries(fields)) {
    const value = body[source];
    if (value != null) out[key] = value;
  }
  return out;
}

// Commands the SwitchBot cloud accepts.
const powerCommand = (value) => ({
  command: value ? "turnOn" : "turnOff",
  parameter: "default",
});
const lockCommand = (value) => ({
  command: value ? "lock" : "unlock",
  parameter: "default",
});
const valueCommand = (name) => (value) => ({
  command: name,
  parameter: String(Math.round(value)),
});

// UI descriptors for the devices that need more than the generic list.
const plugUi = {
  ui: {
    sections: [
      {
        title: "Plug",
        rows: [
          { type: "toggle", key: "on", label: "On/Off" },
          { type: "value", key: "voltage", label: "Voltage", unit: "V" },
          { type: "value", key: "current", label: "Current", unit: "A" },
        ],
      },
    ],
  },
};

const fanUi = {
  ui: {
    sections: [
      {
        title: "Fan",
        rows: [
          { type: "toggle", key: "on", label: "On/Off" },
          {
            type: "segment",
            key: "rotation_speed",
            label: "Speed",
            options: [
              { value: 1, label: "Low" },
              { value: 2, label: "Med" },
              { value: 3, label: "High" },
              { value: 4, label: "Turbo" },
            ],
          },
        ],
      },
    ],
  },
};

// One entry per SwitchBot device type: how the hub presents it, what it
// reports, and which commands it accepts.
const DEVICE_TYPES = {
  Bot: {
    type: "switch",
    caps: ["on", "battery"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { battery: "battery" }),
    }),
    cmds: { on: powerCommand },
  },
  Plug: {
    type: "outlet",
    caps: ["on", "voltage", "current"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { voltage: "voltage", current: "weight" }),
    }),
    cmds: { on: powerCommand },
    ui: plugUi,
  },
  MiniPlug: {
    type: "outlet",
    caps: ["on", "voltage", "current", "battery"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { voltage: "voltage", current: "weight", battery: "battery" }),
    }),
    cmds: { on: powerCommand },
    ui: plugUi,
  },
  Meter: {
    type: "sensor",
    caps: ["temperature", "humidity"],
    parse: (b) => pick(b, { temperature: "temperature", humidity: "humidity" }),
    cmds: {},
  },
  MeterPlus: {
    type: "sensor",
    caps: ["temperature", "humidity", "battery"],
    parse: (b) => pick(b, { temperature: "temperature", humidity: "humidity", battery: "battery" }),
    cmds: {},
  },
  MotionSensor: {
    type: "sensor",
    caps: ["motion", "battery"],
    parse: (b) => ({
      motion: b.moveDetected === true,
      ...pick(b, { battery: "battery" }),
    }),
    cmds: {},
  },
  ContactSensor: {
    type: "sensor",
    caps: ["contact", "battery"],
    parse: (b) => ({
      contact: b.doorState === "OPEN",
      ...pick(b, { battery: "battery" }),
    }),
    cmds: {},
  },
  Curtain: {
    type: "blind",
    caps: ["position", "battery"],
    parse: (b) => pick(b, { position: "slidePosition", battery: "battery" }),
    cmds: { position: valueCommand("setPosition") },
  },
  Lock: {
    type: "lock",
    caps: ["locked", "battery"],
    parse: (b) => ({
      locked: b.doorState === "LOCKED",
      ...pick(b, { battery: "battery" }),
    }),
    cmds: { locked: lockCommand },
  },
  ColorBulb: {
    type: "light",
    caps: ["on", "brightness", "color_temp"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { brightness: "brightness", color_temp: "colorTemperature" }),
    }),
    cmds: {
      on: powerCommand,
      brightness: valueCommand("setBrightness"),
      color_temp: valueCommand("setColorTemperature"),
    },
  },
  CeilingLight: {
    type: "light",
    caps: ["on", "brightness"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { brightness: "brightness" }),
    }),
    cmds: { on: powerCommand, brightness: valueCommand("setBrightness") },
  },
  Humidifier: {
    type: "humidifier",
    caps: ["on"],
    parse: (b) => ({ on: b.power === "on" }),
    cmds: { on: powerCommand },
  },
  SmartFan: {
    type: "fan",
    caps: ["on", "rotation_speed"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { rotation_speed: "speed" }),
    }),
    cmds: { on: powerCommand, rotation_speed: valueCommand("setSpeed") },
    ui: fanUi,
  },
  RobotVacuumCleaner: {
    type: "vacuum",
    caps: ["on", "battery"],
    parse: (b) => ({
      on: b.power === "on",
      ...pick(b, { battery: "battery" }),
    }),
    cmds: { on: powerCommand },
  },
  Keypad: {
    type: "sensor",
    caps: ["battery"],
    parse: (b) => pick(b, { battery: "battery" }),
    cmds: {},
  },
};

// Alias duplicate device types to their canonical entries.
DEVICE_TYPES.WoMeter = DEVICE_TYPES.MeterPlus;
DEVICE_TYPES.WoMotion = DEVICE_TYPES.MotionSensor;
DEVICE_TYPES.WoContact = DEVICE_TYPES.ContactSensor;
DEVICE_TYPES.WoLock = DEVICE_TYPES.Lock;
DEVICE_TYPES.StripLight = DEVICE_TYPES.ColorBulb;
DEVICE_TYPES.LightStrip = DEVICE_TYPES.CeilingLight;
DEVICE_TYPES.RobotVacuumCleanerS10 = DEVICE_TYPES.RobotVacuumCleaner;

// The state a device starts with, per capability.
const DEFAULT_STATE = {
  on: false,
  battery: 100,
  locked: true,
  position: 50,
  motion: false,
  contact: false,
  temperature: 0,
  humidity: 0,
  brightness: 100,
  color_temp: 4000,
  rotation_speed: 1,
  voltage: 0,
  current: 0,
};

let log = null;
let pollTimer = null;
let pollInFlight = false;
let token = "";
let secret = "";
const deviceMap = new Map();
let savedApi = null;

function signHeaders() {
  const t = Date.now().toString();
  const nonce = crypto.randomUUID();
  const sign = crypto
    .createHmac("sha256", secret)
    .update(token + t + nonce)
    .digest("hex");
  return {
    Authorization: "Bearer " + token,
    sign: sign,
    t: t,
    nonce: nonce,
  };
}

async function apiRequest(method, path, body) {
  const headers = signHeaders();
  if (body) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch("https://" + API_HOST + API_PREFIX + path, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.text();
  try {
    return JSON.parse(data);
  } catch (e) {
    throw new Error("Bad API response: " + data.slice(0, 300));
  }
}

// Last state published per device.
const lastKnown = new Map();

/** Publish only what changed, and keep the baseline for the next cycle. */
function guardUpdate(deviceId, state, api) {
  if (!state || Object.keys(state).length === 0) return;
  const prev = lastKnown.get(deviceId);
  const changed =
    !prev || Object.entries(state).some(([k, v]) => v !== prev[k]);
  if (!changed) return;
  api.updateDeviceState(deviceId, state);
  lastKnown.set(deviceId, { ...prev, ...state });
}

async function pollStatuses(api) {
  for (const [deviceId, info] of deviceMap) {
    try {
      const res = await apiRequest(
        "GET",
        "/devices/" + info.deviceId + "/status",
      );
      if (res.statusCode !== 100) {
        log("warn",
          "Status poll failed for " + info.name + ": code " + res.statusCode,
        );
        continue;
      }
      const state = DEVICE_TYPES[info.deviceType].parse(res.body);
      guardUpdate(deviceId, state, api);
    } catch (err) {
      log("warn", "Error polling " + info.name + ": " + err.message);
    }
  }
}

async function initializeDevices(api) {
  const res = await apiRequest("GET", "/devices");
  if (res.statusCode !== 100) {
    throw new Error(
      "API returned code " + res.statusCode + ": " + JSON.stringify(res),
    );
  }
  const list = res.body.deviceList || [];
  if (list.length === 0) {
    log("warn", "No SwitchBot devices found");
    return;
  }
  for (const dev of list) {
    const desc = DEVICE_TYPES[dev.deviceType];
    if (!desc) {
      log("debug",
        "Skipping unsupported device type: " +
          dev.deviceType +
          " (" +
          dev.deviceName +
          ")",
      );
      continue;
    }
    const did = "switchbot-" + dev.deviceId;
    const caps = desc.caps;
    const initState = {};
    for (const c of caps) {
      if (Object.hasOwn(DEFAULT_STATE, c)) initState[c] = DEFAULT_STATE[c];
    }
    deviceMap.set(did, {
      deviceId: dev.deviceId,
      name: dev.deviceName,
      deviceType: dev.deviceType,
    });
    api.registerDevice({
      id: did,
      name: dev.deviceName,
      type: desc.type,
      capabilities: caps,
      state: initState,
      metadata: {
        activity: {
          battery: { label: "Battery", threshold: 5 },
        },
        ...(desc.ui || {}),
      },
    });
    log("info", "Registered " + dev.deviceType + ": " + dev.deviceName);
  }
  await pollStatuses(api);
}

module.exports = {
  start(config, api) {
    savedApi = api;
    token = config.token;
    secret = config.secret;
    log = (level, msg) => api.log(level, `[SwitchBot] ${msg}`);
    if (!token || !secret) {
      log("error", "SwitchBot token and secret are required");
      return;
    }
    deviceMap.clear();
    const intervalMs = (config.pollInterval || 30) * 1000;
    initializeDevices(api).catch((err) => {
      log("error", "Failed to initialize: " + err.message);
    });
    pollTimer = setInterval(async () => {
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        await pollStatuses(api).catch((err) => {
          log("warn", "Poll cycle error: " + err.message);
        });
      } finally {
        pollInFlight = false;
      }
    }, intervalMs);
    pollTimer.unref();
    api.onCommand(async (deviceId, key, value) => {
      const info = deviceMap.get(deviceId);
      if (!info) return;
      const desc = DEVICE_TYPES[info.deviceType];
      const fn = desc.cmds[key];
      const cmd = fn
        ? { ...fn(value), commandType: "command" }
        : null;
      if (!cmd) {
        log("warn", "Unsupported command " + key + " for " + info.deviceType);
        return;
      }
      try {
        const res = await apiRequest(
          "POST",
          "/devices/" + info.deviceId + "/commands",
          cmd,
        );
        if (res.statusCode === 100) {
          const update = {};
          update[key] = value;
          api.updateDeviceState(deviceId, update);
          log("info", "Sent " + cmd.command + " to " + info.name);
        } else {
          log("warn",
            "Command " +
              cmd.command +
              " failed for " +
              info.name +
              ": code " +
              res.statusCode,
          );
        }
      } catch (err) {
        log("error", "Command error for " + info.name + ": " + err.message);
      }
    });
  },
  stop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    pollInFlight = false;
    deviceMap.clear();
    lastKnown.clear();
  },
  setConfig(cfg) {
    const api = savedApi;
    if (!api) return;
    this.stop();
    this.start(cfg, api);
  },
};