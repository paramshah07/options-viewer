# Options Terminal in a container, for running it on a server you reach over the internet.
# See "Running it in the cloud" in the README. The host must set APP_PASSWORD: without it the app
# refuses to start on a public address.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir yfinance
WORKDIR /app
COPY server.py ./
COPY static ./static
# Where the brokerage keys and your shared lists are kept. Mount a disk here so they outlive a redeploy.
ENV OPTIONS_TERMINAL_CONFIG=/data
EXPOSE 8080
CMD ["python", "server.py", "--host", "0.0.0.0", "--port", "8080", "--no-browser"]
