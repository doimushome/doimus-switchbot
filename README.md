# doimus-switchbot

SwitchBot devices — Bot, Curtain, Meter, Plug, Lock, ColorBulb, Humidifier, and more — via the SwitchBot OpenAPI (v1.1).

## Setup

1. Get API token + secret from the SwitchBot app: Settings → App Version → Developer Options — tap 'Get Token' and copy both values.
2. Install plugin: `POST /api/v1/plugins/install` with `"package": "doimushome/doimus-switchbot", "source": "github", "native": true`
3. Enter token and secret in config.

## Config

| Field | Type | Default | Description |
|---|---|---|---|
| `token` | string | — | SwitchBot API token (required) |
| `secret` | string | — | SwitchBot API secret (required) |
| `pollInterval` | int | 30 | Poll interval in seconds |

## Devices

| SwitchBot Type | Doimus Type | Capabilities |
|---|---|---|
| Bot | switch | `on` |
| Curtain | blind | `position` |
| Meter / MeterPlus | sensor | `temperature`, `humidity`, `battery` |
| MotionSensor | sensor | `motion`, `battery` |
| ContactSensor | sensor | `contact`, `battery` |
| Plug / MiniPlug | outlet | `on`, `power`, `voltage` |
| Lock | lock | `locked` |
| ColorBulb | light | `on`, `brightness`, `color_temp` |
| StripLight | light | `on`, `brightness`, `color_temp` |
| Humidifier | humidifier | `on` |
| SmartFan | fan | `on`, `rotation_speed` |

## License

MIT — see [LICENSE.md](./LICENSE.md).
Based on [homebridge-switchbot](https://github.com/OpenWonderLabs/homebridge-switchbot) (ISC).