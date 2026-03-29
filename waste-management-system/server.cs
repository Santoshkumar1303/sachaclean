using System;
using System.Net;
using System.IO;

class SimpleServer {
    static void Main() {
        HttpListener listener = new HttpListener();
        listener.Prefixes.Add("http://localhost:8080/");
        listener.Start();
        Console.WriteLine("Server started on http://localhost:8080/");
        
        while (true) {
            HttpListenerContext context = listener.GetContext();
            HttpListenerRequest request = context.Request;
            HttpListenerResponse response = context.Response;

            string rawUrl = request.RawUrl == "/" ? "/index.html" : request.RawUrl;
            string localPath = "." + rawUrl;

            Console.WriteLine("Request: " + localPath);

            if (File.Exists(localPath)) {
                try {
                    byte[] buffer = File.ReadAllBytes(localPath);
                    if (localPath.EndsWith(".html")) response.ContentType = "text/html";
                    else if (localPath.EndsWith(".css")) response.ContentType = "text/css";
                    else if (localPath.EndsWith(".js")) response.ContentType = "application/javascript";
                    
                    response.ContentLength64 = buffer.Length;
                    Stream output = response.OutputStream;
                    output.Write(buffer, 0, buffer.Length);
                    output.Close();
                } catch (Exception ex) {
                    Console.WriteLine("Error serving file: " + ex.Message);
                    response.StatusCode = 500;
                    response.Close();
                }
            } else {
                response.StatusCode = 404;
                response.Close();
            }
        }
    }
}
