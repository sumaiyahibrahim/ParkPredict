#include <WiFi.h>
#include <WebServer.h>

#include "secrets.h"

// Ultrasonic sensor pins
const int trigPins[4] = {13, 14, 16, 17};
const int echoPins[4] = {34, 35, 32, 33};

WebServer server(80);

float readDistance(int slot) {
  digitalWrite(trigPins[slot], LOW);
  delayMicroseconds(2);

  digitalWrite(trigPins[slot], HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPins[slot], LOW);

  long duration = pulseIn(echoPins[slot], HIGH, 30000);

  if (duration == 0) return -1;
  return duration * 0.0343 / 2.0;
}

void addCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleStatus() {
  String json = "{";

  for (int i = 0; i < 4; i++) {
    if (i > 0) delay(60);
    float distance = readDistance(i);
    String status;

    if (distance < 2 || distance > 400) {
      status = "unknown";
    } else if (distance <= 15) {
      status = "occupied";
    } else {
      status = "available";
    }

    if (i > 0) json += ",";
    json += "\"slot" + String(i + 1) + "\":\"" + status + "\"";
    if (status != "unknown") {
      json += ",\"distance" + String(i + 1) + "\":" + String(distance, 1);
    }
  }

  json += "}";
  addCorsHeaders();
  server.send(200, "application/json", json);
}

void setup() {
  Serial.begin(115200);

  for (int i = 0; i < 4; i++) {
    pinMode(trigPins[i], OUTPUT);
    pinMode(echoPins[i], INPUT);
  }

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);

  Serial.print("Connecting to Wi-Fi");

  WiFi.onEvent([](WiFiEvent_t event) { Serial.println(WiFi.localIP()); }, ARDUINO_EVENT_WIFI_STA_GOT_IP);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  server.on("/status", HTTP_GET, handleStatus);

  server.on("/status", HTTP_OPTIONS, []() {
    addCorsHeaders();
    server.send(204);
  });

  server.begin();
  Serial.println("Parking server started");
}

void loop() {
  static unsigned long lastRetry = 0;
  if (WiFi.status() != WL_CONNECTED && millis() - lastRetry >= 10000) {
    lastRetry = millis();
    WiFi.reconnect();
  }
  server.handleClient();
}
