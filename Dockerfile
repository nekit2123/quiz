FROM node:24-alpine
WORKDIR /app
# copy only necessary files
COPY quiz/package*.json ./quiz/
COPY quiz/quiz.csproj ./quiz/
# install dependencies for quiz
RUN npm --prefix quiz ci --only=production
# copy app
COPY quiz/ ./quiz/
EXPOSE 3000
ENV NODE_ENV=production
CMD ["npm","start"]
