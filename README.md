# 导频校速台

从立体声第二轨的稳定导频估计局部播放速度，标出失锁区并用速度积分建立时基，把第一轨重采样成校速后的单声道 WAV。

## 启动

需要 Node.js 20 或更高版本及 npm。支持 Linux。使用原生 JavaScript、HTML 和 CSS，无 npm 第三方依赖。

```sh
npm run build
npm start
```

浏览器打开 `http://127.0.0.1:8080`。需要不同端口时可运行 `PORT=8081 npm start`。

## 使用

加载样例或双轨 PCM WAV，左声道为节目、右声道为导频。填入标称导频频率和可桥接窗数，点击校速。选速度图中的观察窗核对结果，试听并下载校速单声道 WAV 或 JSON 报告。

## 验证

`npm run demo` 运行内置素材的十项业务演示并打印结果。`npm run demo -- input` 只执行一项。专用测试套件留待后续开发。更多业务规则见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
