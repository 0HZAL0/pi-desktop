// Built as a separate .NET Framework executable. The elevated process never
// imports plugin code, PowerShell, Node, files supplied by a model, or scripts.
internal static class Admin {
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeClientProcessId(IntPtr pipe,out int id);
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(IntPtr pipe,out int id);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int MessageBox(IntPtr h,string body,string title,uint flags);
    static readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=1024*1024,RecursionLimit=12};
    static readonly Encoding utf=new UTF8Encoding(false,true);
    public sealed class Request {
        public string action,handle,title,text,query;
        public string @ref;
    }
    static string Self(){return Process.GetCurrentProcess().MainModule.FileName;}
    static void Require(bool ok){
        if(!ok)throw new InvalidOperationException("管理员辅助进程未能核实授权范围");
    }
    static void Bridge(string[] args){
        int pid=int.Parse(args[1]);
        long handle=long.Parse(args[2]);
        int minutes=int.Parse(args[5]);
        Require((minutes==5||minutes==15||minutes==30)&&pid>0 && handle>0 && Regex.IsMatch(args[3],@"^Local\\PiCU-[a-f0-9-]{36}$"));
        var scope=PiWindow.Probe(handle,pid);
        // Only the ordinary bridge may defer a denied token query. Serve and
        // Execute still require a positively identified high-integrity target.
        Require((scope.integrity==PiWindow.TokenAccessDenied ||
                 scope.integrity>=0x3000 && scope.integrity<0x4000) && scope.birth==args[4]);
        using(var app=Process.GetProcessById(pid)){
            Require(app.SessionId==Process.GetCurrentProcess().SessionId && Allowed(app));
        }
        string pipe="PiCU-"+Guid.NewGuid().ToString("N");
        var acl=new PipeSecurity();
        acl.SetAccessRuleProtection(true,false);
        acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,PipeAccessRights.FullControl,AccessControlType.Allow));
        using(var channel=new NamedPipeServerStream(pipe,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous,8192,8192,acl)){
            string command="--target "+Process.GetCurrentProcess().Id+" "+pipe+" "+pid+" "+handle+" "+args[3]+" "+scope.birth+" "+minutes;
            var start=new ProcessStartInfo(Self(),command){UseShellExecute=true,Verb="runas",WorkingDirectory=Path.GetDirectoryName(Self())};
            using(var child=Process.Start(start)){
                Require(child!=null);
                var connected=channel.BeginWaitForConnection(null,null);
                Require(connected.AsyncWaitHandle.WaitOne(15000));
                channel.EndWaitForConnection(connected);
                int peer;
                Require(GetNamedPipeClientProcessId(channel.SafePipeHandle.DangerousGetHandle(),out peer)&&peer==child.Id&&!child.HasExited);
                var reader=new StreamReader(channel,utf);
                var writer=new StreamWriter(channel,utf){AutoFlush=true};
                string hello=reader.ReadLine();
                Require(hello=="ready");
                var input=new StreamReader(Console.OpenStandardInput(),utf);
                var output=new StreamWriter(Console.OpenStandardOutput(),utf){AutoFlush=true};
                output.WriteLine(hello);
                string line;
                while((line=input.ReadLine())!=null){
                    Require(line.Length<=24576);
                    writer.WriteLine(line);
                    var response=reader.ReadLine();
                    if(response==null)return;
                    output.WriteLine(response);
                }
            }
        }
    }
    static void Validate(Request r){
        string text=r.text??"";
        Require(text.Length<=1500 && (r.query??"").Length<=100 && (r.@ref??"").Length<=32);
        switch(r.action){
            case "bind":case "restore":case "observe":case "visual":case "focus":case "surface":
            case "click":case "focus_control":break;
            case "fill":case "type_text":
                Require(text.Length>0 && !Regex.IsMatch(text,@"[\x00-\x1f\u202a-\u202e\u2066-\u2069]"));break;
            case "scroll":Require(text=="up"||text=="down");break;
            case "window":
                Require(Regex.IsMatch(text,@"\A(?:info|focus|minimize|maximize|restore|left|right|top|bottom|center|move|resize|place),[0-9]{1,2}(?:,(?:-1|[0-9]{1,5})){4}\z"));break;
            case "hotkey":
                Require(Regex.IsMatch(text,@"^(?:9|13|27|32|3[3-9]|40|8|46|113|114|116|17\+(?:65|70|90|89)|(?:17\+)?16\+(?:9|3[3-9]|40))$"));break;
            case "motion":
                Require(text.Length<=90&&String.IsNullOrEmpty(r.query)&&String.IsNullOrEmpty(r.@ref));break;
            case "pointerInput":
                Require(Regex.IsMatch(text,@"^-?\d{1,6},-?\d{1,6},-?\d{1,6},-?\d{1,6},[0-5],-?\d{1,2}$"));break;
            default:throw new InvalidOperationException("此动作不在管理员窗口授权范围内");
        }
    }
    static string Execute(string line,long handle,int pid,string birth){
        try{
            Require(line.Length<=24576);
            var r=json.Deserialize<Request>(line);
            Validate(r);
            var target=PiWindow.Probe(handle,pid);
            Require(target.integrity>=0x3000 && target.integrity<0x4000 && target.birth==birth);
            if(target.handle!=r.handle || target.title!=r.title)
                throw new InvalidOperationException("窗口绑定已变化，请重新观察");
            PiWindow.Dialog=target.popup;
            return json.Serialize(PiWindow.Run(r.action,long.Parse(target.handle),pid,target.title,r.@ref,r.text,r.query,0));
        }catch(Exception e){return json.Serialize(new {error=e.GetBaseException().Message});}
    }
    static bool Allowed(Process app){
        return !Regex.IsMatch(app.ProcessName,@"^(?:consent|lsass|winlogon|logonui|credentialuibroker|services|cmd|pwsh|powershell|windowsterminal|conhost|regedit|mmc|taskmgr|msiexec|explorer)$",RegexOptions.IgnoreCase);
    }
    static void Serve(string[] args){
        Require(PiWindow.Integrity(Process.GetCurrentProcess().Id)==0x3000);
        int server=int.Parse(args[1]),pid=int.Parse(args[3]);
        long handle=long.Parse(args[4]);
        Require(Regex.IsMatch(args[2],@"^PiCU-[a-f0-9]{32}$") && Regex.IsMatch(args[5],@"^Local\\PiCU-[a-f0-9-]{36}$"));
        using(var channel=new NamedPipeClientStream(".",args[2],PipeDirection.InOut,PipeOptions.None,TokenImpersonationLevel.Identification))
        using(var parent=Process.GetProcessById(server))
        using(var app=Process.GetProcessById(pid)){
            channel.Connect(8000);
            int peer;
            Require(GetNamedPipeServerProcessId(channel.SafePipeHandle.DangerousGetHandle(),out peer)&&peer==server);
            Require(String.Equals(Self(),parent.MainModule.FileName,StringComparison.OrdinalIgnoreCase));
            Require(parent.SessionId==app.SessionId && app.SessionId==Process.GetCurrentProcess().SessionId);
            var target=PiWindow.Probe(handle,pid);
            Require(target.integrity>=0x3000 && target.integrity<0x4000 && target.birth==args[6]);
            Require(Allowed(app));
            PiWindow.Watch(args[5]);
            PiWindow.AdminScope=true;
            int minutes=int.Parse(args[7]);
            Require(minutes==5||minutes==15||minutes==30);
            var deadline=DateTime.UtcNow.AddMinutes(minutes+1);
            using(var timer=new System.Threading.Timer(delegate(object state){
                bool stop;
                try{stop=parent.HasExited||app.HasExited||DateTime.UtcNow>deadline;}
                catch{stop=true;}
                if(stop){try{PiWindow.EndMotion();}finally{Environment.Exit(2);}}
            },null,300,300)){
                string caption=Regex.Replace(target.parentTitle,@"[\p{Cc}\p{Cf}]"," ");
                string detail="允许 Pi 在当前任务中读取和操作此管理员窗口及其同进程弹窗？\n\n"+
                    app.MainModule.FileName+"\nPID "+pid+" · 窗口 "+handle+"\n"+caption.Substring(0,Math.Min(caption.Length,120))+
                    "\n\n本轮最长 "+minutes+" 分钟。模型可接收控件内容及请求的截图，调整窗口、点击和输入，包括最长 5 秒的持续键鼠操作。这可能修改系统设置。只允许你信任的任务。";
                Require(MessageBox(IntPtr.Zero,detail,"Pi Desktop · 管理员窗口授权",0x00050134)==6);
                var reader=new StreamReader(channel,utf);
                var writer=new StreamWriter(channel,utf){AutoFlush=true};
                writer.WriteLine("ready");
                string line;
                while((line=reader.ReadLine())!=null)writer.WriteLine(Execute(line,handle,pid,args[6]));
            }
        }
    }
    [STAThread] static int Main(string[] args){
        try{
            if(args.Length==6 && args[0]=="--bridge"){
                Bridge(args);
            }else if(args.Length==8 && args[0]=="--target")Serve(args);
            else return 1;
            return 0;
        }catch(Exception){return 2;}
    }
}
