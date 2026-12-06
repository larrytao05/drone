# PX4 SITL with Gazebo Harmonic and a gimbal camera, for the optional Gazebo simulator engine.
FROM px4io/px4-sitl-gazebo:v1.18.0

# The simulator renders in software, and Gazebo steps PX4 in lockstep with the renderer:
# the stock 1280x720 at 30 Hz camera slows the whole flight on a machine without a GPU.
ARG CAMERA_WIDTH=640
ARG CAMERA_HEIGHT=360
ARG CAMERA_RATE_HZ=10
RUN model=/opt/px4-gazebo/share/gz/models/gimbal/model.sdf \
    && grep -q '<width>1280</width>' "$model" \
    && grep -q '<height>720</height>' "$model" \
    && grep -q '<update_rate>30</update_rate>' "$model" \
    && sed -i \
        -e "s|<width>1280</width>|<width>${CAMERA_WIDTH}</width>|" \
        -e "s|<height>720</height>|<height>${CAMERA_HEIGHT}</height>|" \
        -e "s|<update_rate>30</update_rate>|<update_rate>${CAMERA_RATE_HZ}</update_rate>|" \
        "$model"

# The camera feed encodes JPEG frames; the base image ships no encoder for Python.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-pil \
    && rm -rf /var/lib/apt/lists/*
COPY sim_camera_feed.py /opt/sim/sim_camera_feed.py

ENV HEADLESS=1 PX4_SIM_MODEL=gz_x500_gimbal
