FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
COPY requirements ./requirements
RUN pip install --no-cache-dir -r requirements/api.txt
COPY redaction_service ./redaction_service
COPY configs ./configs
# models are mounted read-only at runtime; weights and private images never enter the build context.
ENV PYTHONUNBUFFERED=1 PADDLE_PDX_CACHE_HOME=/tmp/paddlex
CMD ["python", "-m", "uvicorn", "redaction_service.api:app", "--host", "0.0.0.0", "--port", "8010", "--no-access-log"]
