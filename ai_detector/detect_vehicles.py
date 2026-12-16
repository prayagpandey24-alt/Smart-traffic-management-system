#!/usr/bin/env python3
"""
MetroPulse AI — Local Python OpenCV + Ultralytics YOLOv8 Vehicle Detector.
Processes an uploaded traffic video, detects cars, motorcycles, buses, and trucks,
draws bounding boxes with class labels and confidence scores, writes an annotated MP4,
extracts representative annotated frames, and emits JSON progress/results on stdout.
"""

import argparse
import json
import os
import sys

try:
    import cv2
    from ultralytics import YOLO
except ImportError as exc:
    sys.stderr.write(
        f"Missing Python dependency: {exc}. Install with: pip install -r ai_detector/requirements.txt\n"
    )
    sys.exit(2)

# COCO dataset vehicle class IDs
VEHICLE_CLASSES = {
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}

CLASS_COLORS = {
    "car": (245, 180, 34),        # Cyan-Blue BGR
    "motorcycle": (129, 185, 16), # Emerald BGR
    "bus": (38, 167, 245),        # Amber BGR
    "truck": (68, 68, 239),       # Crimson BGR
}


def main() -> None:
    parser = argparse.ArgumentParser(description="YOLOv8 Traffic Vehicle Detector")
    parser.add_argument("--input", required=True, help="Path to input traffic video")
    parser.add_argument("--output-video", required=True, help="Path to output annotated MP4")
    parser.add_argument("--frames-dir", required=True, help="Directory for sample annotated JPEG frames")
    parser.add_argument("--job-id", required=True, help="Detection job ID")
    parser.add_argument("--model", default="yolov8n.pt", help="YOLO weights file")
    args = parser.parse_args()

    cap = cv2.VideoCapture(args.input)
    if not cap.isOpened():
        sys.stderr.write(f"Unable to open video file: {args.input}\n")
        sys.exit(1)

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

    os.makedirs(os.path.dirname(args.output_video), exist_ok=True)
    os.makedirs(args.frames_dir, exist_ok=True)

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(args.output_video, fourcc, fps, (width, height))

    model = YOLO(args.model)

    # Sample up to 60 frames evenly across the video for fast, responsive analysis
    sample_stride = max(1, total_frames // 45) if total_frames > 0 else 5
    snapshot_stride = max(1, total_frames // 6) if total_frames > 0 else 15

    counts_total = {"car": 0, "motorcycle": 0, "bus": 0, "truck": 0}
    confidences = []
    annotated_frames = []
    frame_idx = 0
    analyzed_count = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        frame_idx += 1
        frame_detections = []
        frame_counts = {"car": 0, "motorcycle": 0, "bus": 0, "truck": 0, "total": 0}

        if frame_idx % sample_stride == 1 or sample_stride == 1:
            results = model.predict(frame, conf=0.35, verbose=False)
            analyzed_count += 1

            for res in results:
                if res.boxes is None:
                    continue
                for box in res.boxes:
                    cls_id = int(box.cls[0])
                    if cls_id not in VEHICLE_CLASSES:
                        continue
                    cls_name = VEHICLE_CLASSES[cls_id]
                    conf = float(box.conf[0])
                    x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].tolist()]

                    counts_total[cls_name] += 1
                    frame_counts[cls_name] += 1
                    frame_counts["total"] += 1
                    confidences.append(conf)

                    color = CLASS_COLORS[cls_name]
                    cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
                    label = f"{cls_name.upper()} {conf * 100:.0f}%"
                    cv2.putText(
                        frame,
                        label,
                        (x1, max(20, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.55,
                        color,
                        2,
                    )

                    frame_detections.append(
                        {
                            "vehicle_class": cls_name,
                            "confidence": round(conf, 3),
                            "box_2d": [
                                int((y1 / height) * 1000),
                                int((x1 / width) * 1000),
                                int((y2 / height) * 1000),
                                int((x2 / width) * 1000),
                            ],
                        }
                    )

            if len(annotated_frames) < 6 and (frame_idx % snapshot_stride == 1 or len(annotated_frames) == 0):
                snap_name = f"frame_{len(annotated_frames) + 1:02d}.jpg"
                snap_path = os.path.join(args.frames_dir, snap_name)
                cv2.imwrite(snap_path, frame)
                annotated_frames.append(
                    {
                        "frameIndex": len(annotated_frames) + 1,
                        "timestampSec": round(frame_idx / fps, 2),
                        "imageUrl": f"/uploads/frames/{args.job_id}/{snap_name}",
                        "width": width,
                        "height": height,
                        "counts": frame_counts,
                        "detections": frame_detections,
                    }
                )

            print(
                json.dumps(
                    {
                        "type": "progress",
                        "frames_total": max(analyzed_count, total_frames // sample_stride),
                        "frames_analyzed": analyzed_count,
                    }
                ),
                flush=True,
            )

        writer.write(frame)

    cap.release()
    writer.release()

    total_vehicles = sum(counts_total.values())
    avg_conf = round(sum(confidences) / len(confidences), 3) if confidences else 0.0

    summary = {
        "frames_total": analyzed_count,
        "frames_analyzed": analyzed_count,
        "total_vehicles": total_vehicles,
        "cars_count": counts_total["car"],
        "buses_count": counts_total["bus"],
        "trucks_count": counts_total["truck"],
        "motorcycles_count": counts_total["motorcycle"],
        "avg_confidence": avg_conf,
        "annotated_frames": annotated_frames,
    }
    print(json.dumps({"type": "complete", "summary": summary}), flush=True)


if __name__ == "__main__":
    main()
