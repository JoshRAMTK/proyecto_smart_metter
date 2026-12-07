FROM python:3.12-alpine
WORKDIR /app
COPY simulate.py .
ENV BACKEND_URL=http://localhost:3001
ENV SITE_ID=site-01
ENV PERIOD_S=1.0
ENV ITERATIONS=0
CMD ["python", "simulate.py"]
