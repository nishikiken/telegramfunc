FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HOST=0.0.0.0 PORT=8787
WORKDIR /srv/app
COPY requirements.txt .
RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY app.py bot.py LICENSE ./
COPY licenses ./licenses
COPY docs ./docs
USER 65534:65534
EXPOSE 8787
CMD ["/opt/venv/bin/python", "-B", "app.py"]
