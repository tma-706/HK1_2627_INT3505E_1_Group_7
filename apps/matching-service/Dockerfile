FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY matching_service ./matching_service
ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "uvicorn", "matching_service.api:app", "--host", "0.0.0.0", "--port", "8020", "--no-access-log"]
