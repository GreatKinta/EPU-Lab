"""Integration and algorithm verification tests for EPU IoT Lab Workbench."""

from test_borrowing import loan
from test_inventory import create


def test_iot_templates_and_live_inventory_mapping(client, accounts):
    esp = create(
        client,
        accounts,
        code="EQ-0011",
        name="ESP32 DevKit",
        product_type="Vi điều khiển",
        quantity_total=8,
        price="210000.00",
    )
    temp = create(
        client,
        accounts,
        code="EQ-0006",
        name="Cảm biến nhiệt độ",
        product_type="Cảm biến",
        quantity_total=12,
        price="85000.00",
    )

    res = client.get("/api/v1/iot-lab/templates", headers=accounts["student"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["templates"]) == 4
    smart = next(t for t in body["templates"] if t["key"] == "smart_server_env")
    kit_by_code = {k["code"]: k for k in smart["kit"]}
    assert kit_by_code["EQ-0011"]["equipment_id"] == esp["id"]
    assert kit_by_code["EQ-0011"]["quantity_available"] == 8
    assert kit_by_code["EQ-0006"]["equipment_id"] == temp["id"]
    assert kit_by_code["EQ-0006"]["asset_value"] == "85000.00"


def test_iot_simulation_algorithms_reduce_noise_and_generate_firmware(client, accounts):
    create(client, accounts, code="EQ-0001", name="Arduino Uno R3", quantity_total=5)
    create(client, accounts, code="EQ-0015", name="Cảm biến siêu âm", quantity_total=10)

    # Spike-heavy ultrasonic scenario: Median filter must significantly reduce RMSE vs Raw
    res = client.post(
        "/api/v1/iot-lab/simulate",
        json={
            "template_key": "robot_obstacle_guard",
            "controller_code": "EQ-0001",
            "sensor_codes": ["EQ-0015"],
            "actuator_codes": ["EQ-0023", "EQ-0026"],
            "instrument_codes": ["EQ-0012"],
            "algorithm": "MEDIAN",
            "compare_algorithm": "KALMAN_1D",
            "samples": 80,
            "window_size": 5,
            "kalman_q": 0.15,
            "kalman_r": 4.0,
            "threshold": 25.0,
            "hysteresis": 3.0,
            "noise_std": 2.0,
            "spike_prob": 0.15,
            "seed": 2027,
            "language": "arduino_cpp",
        },
        headers=accounts["student"],
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["series"]) == 80
    assert body["metrics"]["filtered_rmse"] < body["metrics"]["raw_rmse"]
    assert body["metrics"]["noise_reduction_pct"] > 20.0
    assert body["metrics"]["snr_gain_db"] > 1.5
    assert body["metrics"]["compare_rmse"] is not None
    assert "void setup()" in body["generated_code"]
    assert "filterSample" in body["generated_code"]
    assert len(body["wiring"]) >= 3

    # MicroPython generation check with Kalman 1D
    py_res = client.post(
        "/api/v1/iot-lab/simulate",
        json={
            "template_key": "signal_calibration_bench",
            "algorithm": "KALMAN_1D",
            "samples": 80,
            "kalman_q": 0.08,
            "kalman_r": 0.45,
            "threshold": 3.3,
            "hysteresis": 0.2,
            "noise_std": 0.45,
            "spike_prob": 0.08,
            "seed": 2029,
            "language": "micropython",
        },
        headers=accounts["student"],
    )
    assert py_res.status_code == 200, py_res.text
    py_body = py_res.json()
    assert py_body["metrics"]["filtered_rmse"] < py_body["metrics"]["raw_rmse"]
    assert "from machine import ADC, Pin, PWM" in py_body["generated_code"]
    assert "KALMAN_Q" in py_body["generated_code"]


def test_iot_experiments_crud_rbac_idor_and_audit_chain(client, accounts):
    esp = create(
        client, accounts, code="EQ-0011", name="ESP32 DevKit", quantity_total=4, price="210000.00"
    )
    sensor = create(
        client, accounts, code="EQ-0006", name="Cảm biến nhiệt độ", quantity_total=6, price="90000.00"
    )
    stu_loan, _ = loan(client, accounts, [(esp, 1), (sensor, 2)])
    # Verify total_asset_value on loan detail (210,000 + 2*90,000 = 390,000.00)
    loan_detail = client.get(f"/api/v1/loans/{stu_loan['id']}", headers=accounts["student"])
    assert loan_detail.status_code == 200
    assert loan_detail.json()["total_asset_value"] == "390000.00"

    # Student 1 saves an experiment linked to their own loan
    created = client.post(
        "/api/v1/iot-lab/experiments",
        json={
            "title": "Thí nghiệm giám sát nhiệt độ phòng Server",
            "notes": "Kalman 1D giảm nhiễu tốt hơn tín hiệu thô.",
            "template_key": "smart_server_env",
            "controller_code": "EQ-0011",
            "sensor_codes": ["EQ-0006"],
            "actuator_codes": ["EQ-0026"],
            "instrument_codes": [],
            "algorithm": "KALMAN_1D",
            "compare_algorithm": "MOVING_AVERAGE",
            "samples": 80,
            "window_size": 5,
            "kalman_q": 0.08,
            "kalman_r": 2.5,
            "threshold": 35.0,
            "hysteresis": 2.0,
            "noise_std": 2.2,
            "spike_prob": 0.06,
            "seed": 2026,
            "language": "arduino_cpp",
            "linked_loan_id": stu_loan["id"],
        },
        headers=accounts["student"],
    )
    assert created.status_code == 201, created.text
    exp = created.json()
    assert exp["code"].startswith("EXP-")
    assert esp["id"] in exp["resolved_equipment_ids"]
    assert sensor["id"] in exp["resolved_equipment_ids"]

    # Dashboard summary counts student's saved IoT experiments
    dash = client.get("/api/v1/dashboard/summary", headers=accounts["student"])
    assert dash.status_code == 200
    assert dash.json()["iot_experiments_count"] == 1

    # Register Student 2: must NOT see or delete Student 1's experiment (anti-IDOR)
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "student2.iot@epu.vn",
            "student_code": "23810310999",
            "phone": "0912345678",
            "full_name": "Sinh viên Hai",
            "password": "Student2@IoT2026!",
        },
    )
    assert reg.status_code == 201, reg.text
    stu2_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    assert client.get(f"/api/v1/iot-lab/experiments/{exp['id']}", headers=stu2_headers).status_code == 404
    assert client.delete(f"/api/v1/iot-lab/experiments/{exp['id']}", headers=stu2_headers).status_code == 404
    assert client.get("/api/v1/iot-lab/experiments", headers=stu2_headers).json()["total"] == 0

    # Staff & Admin can view all student experiments for grading
    staff_list = client.get("/api/v1/iot-lab/experiments", headers=accounts["staff"])
    assert staff_list.status_code == 200
    assert staff_list.json()["total"] == 1

    # Audit chain integrity remains valid with IoTExperimentCreated recorded
    sec = client.get("/api/v1/security/overview", headers=accounts["admin"])
    assert sec.status_code == 200
    assert sec.json()["audit_chain"]["valid"] is True

    # Student 1 deletes own experiment
    assert client.delete(f"/api/v1/iot-lab/experiments/{exp['id']}", headers=accounts["student"]).status_code == 204
    assert client.get("/api/v1/iot-lab/experiments", headers=accounts["student"]).json()["total"] == 0
