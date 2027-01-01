from http.server import BaseHTTPRequestHandler, HTTPServer
import json, uuid, queue
from paho.mqtt import client as mqtt
from engine import simulate, grade, catalog


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.reply(200, catalog())

    def reply(self, status, data):
        self.send_response(status)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_POST(self):
        try:
            d = json.loads(
                self.rfile.read(min(262144, int(self.headers["Content-Length"])))
            )
            if self.path == "/grade":
                return self.reply(200, grade(d["project"], d["lesson"]))
            topic = "lab/" + str(uuid.UUID(d["run"]))
            received = queue.Queue()
            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
            client.on_message = lambda c, u, msg: received.put(json.loads(msg.payload))
            client.connect_timeout = 2
            client.connect("mqtt")
            client.loop_start()
            try:

                def exchange(key, data):
                    channel = topic + "/" + key
                    client.subscribe(channel, qos=1)
                    client.publish(channel, json.dumps(data), qos=1)
                    return received.get(timeout=2)

                inputs = exchange("telemetry", d["inputs"])
                inputs.update(exchange("command", d["command"]))
                result = exchange(
                    "state", simulate(d["code"], inputs, d.get("parts", {}))
                )
                self.reply(200, result)
            finally:
                client.disconnect()
                client.loop_stop()
        except (OSError, queue.Empty):
            self.reply(503, {"error": "MQTT mất kết nối"})
        except Exception as e:
            self.reply(422, {"error": str(e)[:200]})


HTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
